//! Не собрано и не проверено: нужен Mac. Окно, трей, автозапуск, питание и скрытие под окнами
//! написаны по документации macOS; проверить их на живом Mac ещё предстоит.
use std::error::Error;
use std::ffi::c_void;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use tauri::window::Monitor;
use tauri::WebviewWindow;
use tauri_plugin_desktop_underlay::DesktopUnderlayExt;

/// NSWindowOcclusionStateVisible = 1 << 1
const OCCLUSION_VISIBLE: usize = 1 << 1;

static ON_BATTERY: AtomicBool = AtomicBool::new(false);

#[link(name = "objc")]
extern "C" {
    fn sel_registerName(name: *const i8) -> *const c_void;
    fn objc_msgSend();
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGSize {
    width: f64,
    height: f64,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGMainDisplayID() -> u32;
    fn CGDisplayIsAsleep(display: u32) -> u32;
    fn CGGetActiveDisplayList(max_displays: u32, active_displays: *mut u32, display_count: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> CGRect;
}

/// Логические координаты и размер монитора в точках AppKit.
fn target_frame(monitor: &Monitor) -> (CGPoint, CGSize) {
    let scale = monitor.scale_factor();
    let position = monitor.position().to_logical::<f64>(scale);
    let size = monitor.size().to_logical::<f64>(scale);
    (CGPoint { x: position.x, y: position.y }, CGSize { width: size.width, height: size.height })
}

/// Спит ли дисплей выбранного монитора. Если сопоставить его не удалось, смотрим основной.
fn display_asleep(target: Option<&Monitor>) -> bool {
    let Some(monitor) = target else { return unsafe { CGDisplayIsAsleep(CGMainDisplayID()) != 0 } };
    // Угол дисплея в глобальных координатах надёжно различает мониторы; размер может
    // отличаться из-за масштаба, поэтому сопоставляем только начало координат.
    let (origin, _) = target_frame(monitor);
    let mut displays = [0u32; 16];
    let mut count = 0u32;
    let status = unsafe { CGGetActiveDisplayList(displays.len() as u32, displays.as_mut_ptr(), &mut count) };
    if status == 0 {
        for &display in &displays[..(count as usize).min(displays.len())] {
            let bounds = unsafe { CGDisplayBounds(display) };
            let same = (bounds.origin.x - origin.x).abs() < 1.0 && (bounds.origin.y - origin.y).abs() < 1.0;
            if same {
                return unsafe { CGDisplayIsAsleep(display) != 0 };
            }
        }
    }
    unsafe { CGDisplayIsAsleep(CGMainDisplayID()) != 0 }
}

/// `occlusionState` окна: false, если окно закрыто другими окнами или ушло с экрана.
/// Вызывать только на главном потоке: это метод AppKit.
unsafe fn occlusion_visible(window: *mut c_void) -> bool {
    let selector = sel_registerName(b"occlusionState\0".as_ptr() as *const i8);
    let send: unsafe extern "C" fn(*mut c_void, *const c_void) -> usize =
        std::mem::transmute(objc_msgSend as *const ());
    send(window, selector) & OCCLUSION_VISIBLE != 0
}

pub fn init() {
    // pmset есть на всех Mac и не требует прав. Опрос редкий: переключение питания неспешное.
    std::thread::spawn(|| loop {
        if let Ok(output) = Command::new("pmset").args(["-g", "batt"]).output() {
            let text = String::from_utf8_lossy(&output.stdout);
            ON_BATTERY.store(text.contains("Battery Power"), Ordering::Relaxed);
        }
        std::thread::sleep(Duration::from_secs(30));
    });
}

pub fn attach(window: &WebviewWindow, target: Option<&Monitor>) -> Result<(), Box<dyn Error>> {
    window.set_desktop_underlay(true)?;
    keep(window, target);
    Ok(())
}

pub fn show(window: &WebviewWindow) {
    let _ = window.show();
}

/// Ставит окно на выбранный монитор. Смена монитора и разрешения применяется на следующем круге.
pub fn keep(window: &WebviewWindow, target: Option<&Monitor>) -> bool {
    let monitor = target.cloned().or_else(|| window.primary_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        if window.outer_size().ok() != Some(*monitor.size()) || window.outer_position().ok() != Some(*monitor.position()) {
            // Tao отдаёт координаты монитора в пикселях с масштабом самого монитора, а окно
            // пересчитывает переданную позицию по масштабу текущего экрана. На Mac с разным
            // DPI это уводит окно на чужой монитор, поэтому передаём логические точки.
            let scale = monitor.scale_factor();
            let _ = window.set_position(monitor.position().to_logical::<f64>(scale));
            let _ = window.set_size(monitor.size().to_logical::<f64>(scale));
        }
    }
    true
}

/// Окно видно, если не спит дисплей выбранного монитора и окно не перекрыто.
pub fn visible(window: &WebviewWindow, target: Option<&Monitor>) -> bool {
    let (tx, rx) = mpsc::channel();
    let handle = window.clone();
    let target = target.cloned();
    // AppKit можно спрашивать только на главном потоке
    if window
        .run_on_main_thread(move || {
            let state = handle.ns_window().ok().map(|ptr| unsafe {
                !display_asleep(target.as_ref()) && occlusion_visible(ptr)
            });
            let _ = tx.send(state.unwrap_or(true));
        })
        .is_err()
    {
        return true;
    }
    // Если главный поток занят, не останавливаем отрисовку по ошибке
    rx.recv_timeout(Duration::from_millis(120)).unwrap_or(true)
}

pub fn on_battery() -> bool {
    ON_BATTERY.load(Ordering::Relaxed)
}

pub fn restore() {}
