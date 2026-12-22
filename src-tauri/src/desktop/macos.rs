//! Не собрано и не проверено: нужен Mac. Остановка отрисовки под другими окнами ещё не сделана.
use std::error::Error;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::WebviewWindow;
use tauri_plugin_desktop_underlay::DesktopUnderlayExt;

static ON_BATTERY: AtomicBool = AtomicBool::new(false);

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

pub fn visible(_: &WebviewWindow) -> bool {
    true
}

pub fn on_battery() -> bool {
    ON_BATTERY.load(Ordering::Relaxed)
}

pub fn restore() {}
