param(
  [int]$Minutes = 10,
  [int]$SampleSeconds = 20,
  [string]$ReportPath = ""
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $project 'src-tauri\target\release\aquacode.exe'
if (-not (Test-Path -LiteralPath $exe)) {
  throw "Нет релизной сборки: $exe. Сначала выполните npm run tauri -- build --bundles nsis."
}
if (Get-Process aquacode -ErrorAction SilentlyContinue) {
  throw 'Аквариум уже запущен. Закройте его и повторите замер.'
}

$root = Join-Path $env:TEMP ('aquacode-measure-' + [guid]::NewGuid().ToString('N'))
$launch = Get-Date
$app = $null
$oldData = $env:AQUACODE_DATA
$oldCover = $env:AQUACODE_IGNORE_COVER

function Get-WebViewPids([string]$dataRoot, [datetime]$started) {
  $pids = @()
  try {
    $pids = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -ErrorAction Stop |
      Where-Object { $_.CommandLine -and $_.CommandLine -like "*$dataRoot*" } |
      Select-Object -ExpandProperty ProcessId)
  } catch {
    $pids = @()
  }
  if ($pids.Count -eq 0) {
    $pids = @(Get-Process msedgewebview2 -ErrorAction SilentlyContinue |
      Where-Object { $_.StartTime -ge $started.AddSeconds(-2) } |
      Select-Object -ExpandProperty Id)
  }
  return $pids
}

function Stop-Measurement([string]$dataRoot, $process) {
  if ($process -and -not $process.HasExited) {
    Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Milliseconds 500
  try {
    Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -ErrorAction Stop |
      Where-Object { $_.CommandLine -and $_.CommandLine -like "*$dataRoot*" } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  } catch {
    # Приложение уже завершено; дочерние процессы WebView2 уйдут сами
  }
}

function Get-InstanceKey([string]$path) {
  $match = [regex]::Match($path, '\(([^()]*)\)')
  if ($match.Success) { return $match.Groups[1].Value }
  return $null
}

function Get-ProcessPerf([int[]]$pids) {
  $rows = $null
  try { $rows = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process -ErrorAction Stop }
  catch {
    try { $rows = Get-WmiObject -Class Win32_PerfFormattedData_PerfProc_Process -ErrorAction Stop }
    catch { $rows = $null }
  }
  if (-not $rows) { return $null }
  $mem = 0.0
  $cpu = 0.0
  $found = 0
  foreach ($row in $rows) {
    if ([int]$row.IDProcess -in $pids) {
      $mem += [double]$row.WorkingSetPrivate
      $cpu += [double]$row.PercentProcessorTime
      $found++
    }
  }
  if ($found -eq 0) { return $null }
  return @{ mem = $mem; cpu = $cpu }
}

function Get-ProcessCounters([int[]]$pids) {
  $c = Get-Counter -Counter '\Process(*)\ID Process', '\Process(*)\Working Set - Private', '\Process(*)\% Processor Time' -MaxSamples 1 -ErrorAction SilentlyContinue
  if (-not $c) { return $null }
  $map = @{}
  $c.CounterSamples | Where-Object { $_.Path -like '*\ID Process' } | ForEach-Object {
    $key = Get-InstanceKey $_.Path
    if ($key -and $_.CookedValue -gt 0) { $map[$key] = [int]$_.CookedValue }
  }
  $mem = 0.0
  $cpu = 0.0
  $found = 0
  $c.CounterSamples | Where-Object { $_.Path -like '*\Working Set - Private' } | ForEach-Object {
    $key = Get-InstanceKey $_.Path
    if ($map[$key] -in $pids) { $mem += $_.CookedValue; $found++ }
  }
  $c.CounterSamples | Where-Object { $_.Path -like '*\% Processor Time' } | ForEach-Object {
    $key = Get-InstanceKey $_.Path
    if ($map[$key] -in $pids) { $cpu += $_.CookedValue }
  }
  if ($found -eq 0) { return $null }
  return @{ mem = $mem; cpu = $cpu }
}

function Get-Gpu3d([int[]]$pids) {
  $c = Get-Counter -Counter '\GPU Engine(*)\Utilization Percentage' -MaxSamples 1 -ErrorAction SilentlyContinue
  if (-not $c) { return 0 }
  return ($c.CounterSamples | Where-Object {
    $_.InstanceName -match ('pid_(' + ($pids -join '|') + ')_') -and
    $_.InstanceName -match 'engtype_3D'
  } | Measure-Object CookedValue -Sum).Sum
}

try {
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  & node (Join-Path $project 'scripts\make-measure-aquarium.mjs') $root
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось подготовить аквариум для замера.' }

  $env:AQUACODE_DATA = $root
  $env:AQUACODE_IGNORE_COVER = '1'
  $err = Join-Path $root 'app.err'
  $out = Join-Path $root 'app.out'
  Remove-Item $err, $out -ErrorAction SilentlyContinue
  $app = Start-Process -FilePath $exe -PassThru -RedirectStandardError $err -RedirectStandardOutput $out

  $web = @()
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    $app.Refresh()
    if ($app.HasExited) { break }
    $web = @(Get-WebViewPids $root $launch)
    if ($web.Count -gt 0) { break }
  }
  if ($app.HasExited -or $web.Count -eq 0) {
    if (Test-Path $err) { Write-Host (Get-Content $err -ErrorAction SilentlyContinue | Select-Object -Last 10 | Out-String) }
    throw 'WebView2 не появился. Проверьте, что приложение запускается на этом компьютере.'
  }

  Write-Host 'Замер идёт. Не запускайте тяжёлые программы и не открывайте редактор.'
  Start-Sleep -Seconds 20
  $started = Get-Date
  $deadline = $started.AddMinutes($Minutes)
  $logical = [Environment]::ProcessorCount
  $samples = New-Object System.Collections.ArrayList
  $n = 0

  while ((Get-Date) -lt $deadline) {
    $app.Refresh()
    if ($app.HasExited) { throw 'Аквариум завершился во время замера.' }
    $web = @(Get-WebViewPids $root $launch)
    if ($web.Count -eq 0) { throw 'WebView2 завершился во время замера.' }
    $pids = @($app.Id) + $web
    $perf = Get-ProcessPerf $pids
    if (-not $perf) { $perf = Get-ProcessCounters $pids }
    if (-not $perf) {
      throw 'Не удалось прочитать память и CPU процессов. Пришлите вывод этого запуска.'
    }
    $mem = $perf.mem
    $cpu = $perf.cpu
    if ($mem -le 0) { throw 'Счётчик памяти процессов вернул ноль. Пришлите вывод этого запуска.' }
    $gpu = Get-Gpu3d $pids
    $n++
    [void]$samples.Add([pscustomobject]@{
      time = (Get-Date).ToString('HH:mm:ss')
      memMB = [math]::Round($mem / 1MB, 1)
      cpu = [math]::Round($cpu / $logical, 2)
      gpu3d = [math]::Round($gpu, 2)
    })
    Write-Host ("{0}  память {1} МБ, CPU {2}%, GPU 3D {3}%" -f (Get-Date).ToString('HH:mm:ss'), [math]::Round($mem / 1MB, 1), [math]::Round($cpu / $logical, 2), [math]::Round($gpu, 2))
    $left = ($deadline - (Get-Date)).TotalSeconds
    if ($left -gt 0) {
      $pause = [int][math]::Min($SampleSeconds, [math]::Max(1, [math]::Floor($left)))
      Start-Sleep -Seconds $pause
    }
  }

  if ($samples.Count -eq 0) { throw 'Не удалось снять ни одного показания счётчиков.' }
  $finished = Get-Date
  $avgMem = [math]::Round((($samples | Measure-Object memMB -Average).Average), 1)
  $maxMem = ($samples | Measure-Object memMB -Maximum).Maximum
  $avgCpu = [math]::Round((($samples | Measure-Object cpu -Average).Average), 2)
  $maxCpu = ($samples | Measure-Object cpu -Maximum).Maximum
  $avgGpu = [math]::Round((($samples | Measure-Object gpu3d -Average).Average), 2)
  $maxGpu = ($samples | Measure-Object gpu3d -Maximum).Maximum

  $cpuName = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
  $gpuName = (Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join ', '
  $os = Get-CimInstance Win32_OperatingSystem
  $screen = 'не определён'
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $screen = "$($b.Width)×$($b.Height)"
  } catch {
    $vc = Get-CimInstance Win32_VideoController | Select-Object -First 1
    if ($vc.CurrentHorizontalResolution) { $screen = "$($vc.CurrentHorizontalResolution)×$($vc.CurrentVerticalResolution)" }
  }
  if (-not $ReportPath) {
    $ReportPath = Join-Path $project ('docs\measurements\' + (Get-Date -Format 'yyyy-MM-dd') + '-windows-stage6.md')
  }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ReportPath) | Out-Null
  $report = @"
# Нагрузка после этапа 6

Дата: $(Get-Date -Format 'yyyy-MM-dd HH:mm')
Компьютер: $cpuName; $gpuName; $($os.Caption) $($os.Version)
Экран: $screen, логических процессоров: $logical
Инструмент: счётчики производительности Windows — частная рабочая память, % Processor Time, GPU Engine (3D). Релизная сборка, WebView2, редактор закрыт, 60 живых и 30 фоновых кораллов, 8 ламп, обычный режим качества. Окно обоев рисовалось даже под другими окнами (AQUACODE_IGNORE_COVER=1).

| Показатель | Среднее | Максимум |
|---|---:|---:|
| Память всех процессов | $avgMem МБ | $maxMem МБ |
| CPU (от всего процессора) | $avgCpu% | $maxCpu% |
| GPU, 3D | $avgGpu% | $maxGpu% |

Наблюдение: $([math]::Round(($finished - $started).TotalMinutes, 1)) мин, выборок: $($samples.Count), интервал около $SampleSeconds с.
Цель обычного режима: память до 300 МБ, CPU до 2%, GPU до 5%.
"@
  Set-Content -LiteralPath $ReportPath -Value $report -Encoding UTF8
  Write-Host "Отчёт: $ReportPath"
  Write-Host "Среднее: память $avgMem МБ, CPU $avgCpu%, GPU $avgGpu%"
} finally {
  Stop-Measurement $root $app
  if ($null -eq $oldData) { Remove-Item Env:\AQUACODE_DATA -ErrorAction SilentlyContinue } else { $env:AQUACODE_DATA = $oldData }
  if ($null -eq $oldCover) { Remove-Item Env:\AQUACODE_IGNORE_COVER -ErrorAction SilentlyContinue } else { $env:AQUACODE_IGNORE_COVER = $oldCover }
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}



