//! Жизнь окна аквариума: создание, восстановление, остановка отрисовки.
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::webview::{Color, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::{desktop, storage, strings};

/// Возобновление по требованиям – не дольше 0,5 с
const POLL: Duration = Duration::from_millis(250);
/// Пауза между попытками, пока Проводник не готов
const RETRY: Duration = Duration::from_secs(1);
/// Время странице записать последние правки
const FLUSH: Duration = Duration::from_millis(400);

/// Первые три значения wry ставит сам, но свои аргументы их заменяют. Последнее не даёт
/// браузеру счесть окно за иконками закрытым и остановить его.
/// У всех окон программы аргументы должны совпадать, иначе WebView2 не откроет второе.
#[cfg(windows)]
pub const BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion";

/// Режимы качества из раздела 11 требований.
pub const QUALITY_QUIET: u8 = 0;
pub const QUALITY_NORMAL: u8 = 1;
pub const QUALITY_DETAILED: u8 = 2;

pub fn quality_name(quality: u8) -> &'static str {
    match quality {
        QUALITY_QUIET => "quiet",
        QUALITY_DETAILED => "detailed",
        _ => "normal",
    }
}

fn quality_index(name: &str) -> Option<u8> {
    match name.trim() {
        "quiet" => Some(QUALITY_QUIET),
        "normal" => Some(QUALITY_NORMAL),
        "detailed" => Some(QUALITY_DETAILED),
        _ => None,
    }
}

fn quality_file(app: &AppHandle) -> Option<PathBuf> {
    storage::data_dir(app).ok().map(|dir| dir.join("quality.txt"))
}

/// Выбранный пользователем режим. Не зависит от питания.
pub fn load_quality(app: &AppHandle) -> u8 {
    quality_file(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| quality_index(&text))
        .unwrap_or(QUALITY_NORMAL)
}

pub fn save_quality(app: &AppHandle, quality: u8) {
    let Some(path) = quality_file(app) else { return };
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    if let Err(error) = fs::write(path, quality_name(quality)) {
        eprintln!("quality: {error}");
    }
}

pub struct Control {
    /// Пауза, выбранная пользователем
    pub paused: AtomicBool,
    /// Выбранный пользователем режим качества
    pub quality: AtomicU8,
}

impl Control {
    pub fn new(quality: u8) -> Self {
        Self { paused: AtomicBool::new(false), quality: AtomicU8::new(quality) }
    }
}

impl Default for Control {
    fn default() -> Self {
        Self::new(QUALITY_NORMAL)
    }
}

/// Меню в трее замораживает или размораживает нынешнюю жизнь.
pub fn toggle_freeze(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with("wallpaper") {
            let _ = window.eval("window.aquacodeToggleFreeze&&window.aquacodeToggleFreeze()");
        }
    }
}

/// Режим с учётом питания: от батареи всегда тихий.
#[tauri::command]
pub fn get_quality(app: AppHandle) -> String {
    let selected = app.state::<Control>().quality.load(Ordering::Relaxed);
    quality_name(if desktop::on_battery() { QUALITY_QUIET } else { selected }).to_owned()
}

pub fn start(app: AppHandle) {
    desktop::init();
    std::thread::spawn(move || {
        for number in 0u32.. {
            match create(&app, number) {
                Ok((window, loaded)) => {
                    supervise(&app, &window, &loaded);
                    let _ = window.destroy();
                }
                Err(error) => eprintln!("wallpaper: {error}"),
            }
            std::thread::sleep(RETRY);
        }
    });
}

pub fn quit(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with("wallpaper") {
            let _ = window.eval("window.dispatchEvent(new Event('aquarium-flush'))");
        }
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FLUSH);
        app.exit(0);
    });
}

fn create(app: &AppHandle, number: u32) -> Result<(WebviewWindow, Arc<AtomicBool>), Box<dyn std::error::Error>> {
    let loaded = Arc::new(AtomicBool::new(false));
    let on_load = loaded.clone();
    let mut builder = WebviewWindowBuilder::new(app, format!("wallpaper-{number}"), WebviewUrl::App("wallpaper.html".into()))
        .title(strings::APP_NAME)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .background_color(Color(2, 6, 14, 255))
        .on_page_load(move |_, page| {
            if page.event() == PageLoadEvent::Finished {
                on_load.store(true, Ordering::Release);
            }
        });
    if let Some(dir) = crate::storage::webview_dir() {
        builder = builder.data_directory(dir);
    }
    #[cfg(windows)]
    let builder = builder.additional_browser_args(BROWSER_ARGS);
    let window = builder.build()?;
    if let Err(error) = desktop::attach(&window) {
        let _ = window.destroy();
        return Err(error);
    }
    Ok((window, loaded))
}

/// Возвращается, когда окно уничтожено и его нужно создать заново.
fn supervise(app: &AppHandle, window: &WebviewWindow, loaded: &AtomicBool) {
    let mut running = None;
    let mut quality = None;
    while desktop::keep(window) {
        if loaded.swap(false, Ordering::Acquire) {
            desktop::show(window);
            running = None;
            quality = None;
        }
        let run = !app.state::<Control>().paused.load(Ordering::Relaxed) && desktop::visible(window);
        if running != Some(run) {
            running = Some(run);
            let _ = window.eval(format!("window.aquariumRunning={run};window.dispatchEvent(new Event('aquarium-running'))"));
        }
        let selected = app.state::<Control>().quality.load(Ordering::Relaxed);
        let effective = if desktop::on_battery() { QUALITY_QUIET } else { selected };
        if quality != Some(effective) {
            quality = Some(effective);
            let _ = app.emit("aquarium-quality", quality_name(effective));
        }
        std::thread::sleep(POLL);
    }
}
