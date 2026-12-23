//! Не собрано и не проверено: нужен Mac. Окно, трей, автозапуск, питание и скрытие под окнами
//! написаны по документации macOS; проверить их на живом Mac ещё предстоит.
use std::error::Error;
use std::ffi::c_void;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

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

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGMainDisplayID() -> u32;
    fn CGDisplayIsAsleep(display: u32) -> u32;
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

pub fn attach(window: &WebviewWindow) -> Result<(), Box<dyn Error>> {
    window.set_desktop_underlay(true)?;
    keep(window);
    Ok(())
}

pub fn show(window: &WebviewWindow) {
    let _ = window.show();
}

pub fn keep(window: &WebviewWindow) -> bool {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        if window.outer_size().ok() != Some(*monitor.size()) || window.outer_position().ok() != Some(*monitor.position()) {
            let _ = window.set_position(*monitor.position());
            let _ = window.set_size(*monitor.size());
        }
    }
    true
}

pub fn visible(window: &WebviewWindow) -> bool {
    let (tx, rx) = mpsc::channel();
    let handle = window.clone();
    // AppKit можно спрашивать только на главном потоке
    if window
        .run_on_main_thread(move || {
            let state = handle.ns_window().ok().map(|ptr| unsafe {
                CGDisplayIsAsleep(CGMainDisplayID()) == 0 && occlusion_visible(ptr)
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
