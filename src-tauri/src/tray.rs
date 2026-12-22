use std::sync::atomic::Ordering;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{App, Manager};
use tauri_plugin_autostart::ManagerExt;

use crate::editor;
use crate::strings;
use crate::wallpaper::{self, Control, QUALITY_DETAILED, QUALITY_NORMAL, QUALITY_QUIET};

pub fn create(app: &App) -> tauri::Result<()> {
    let autostarts = app.autolaunch().is_enabled().unwrap_or(false);
    let selected = app.state::<Control>().quality.load(Ordering::Relaxed);
    let open = MenuItem::with_id(app, "editor", strings::EDITOR, true, None::<&str>)?;
    let freeze = MenuItem::with_id(app, "freeze", strings::FREEZE, true, None::<&str>)?;
    let pause = CheckMenuItem::with_id(app, "pause", strings::PAUSE, true, false, None::<&str>)?;
    let quiet = CheckMenuItem::with_id(app, "quality-quiet", strings::QUALITY_QUIET, true, selected == QUALITY_QUIET, None::<&str>)?;
    let normal = CheckMenuItem::with_id(app, "quality-normal", strings::QUALITY_NORMAL, true, selected == QUALITY_NORMAL, None::<&str>)?;
    let detailed = CheckMenuItem::with_id(app, "quality-detailed", strings::QUALITY_DETAILED, true, selected == QUALITY_DETAILED, None::<&str>)?;
    let quality = Submenu::with_items(app, strings::QUALITY, true, &[&quiet, &normal, &detailed])?;
    let autostart = CheckMenuItem::with_id(app, "autostart", strings::AUTOSTART, true, autostarts, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", strings::QUIT, true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &freeze, &pause, &quality, &autostart, &line, &quit])?;

    let mut tray = TrayIconBuilder::with_id("main").tooltip(strings::APP_NAME).menu(&menu);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(move |app, event| match event.id().as_ref() {
        "editor" => editor::open(app),
        "freeze" => wallpaper::toggle_freeze(app),
        "pause" => {
            let paused = pause.is_checked().unwrap_or(false);
            app.state::<Control>().paused.store(paused, Ordering::Relaxed);
        }
        "quality-quiet" | "quality-normal" | "quality-detailed" => {
            let chosen = match event.id().as_ref() {
                "quality-quiet" => QUALITY_QUIET,
                "quality-detailed" => QUALITY_DETAILED,
                _ => QUALITY_NORMAL,
            };
            app.state::<Control>().quality.store(chosen, Ordering::Relaxed);
            wallpaper::save_quality(app, chosen);
            let _ = quiet.set_checked(chosen == QUALITY_QUIET);
            let _ = normal.set_checked(chosen == QUALITY_NORMAL);
            let _ = detailed.set_checked(chosen == QUALITY_DETAILED);
        }
        "autostart" => {
            let launcher = app.autolaunch();
            let result = if autostart.is_checked().unwrap_or(false) { launcher.enable() } else { launcher.disable() };
            if let Err(error) = result {
                eprintln!("autostart: {error}");
            }
            // Галочка показывает то, что записано в системе
            let _ = autostart.set_checked(launcher.is_enabled().unwrap_or(false));
        }
        "quit" => wallpaper::quit(app),
        _ => {}
    })
    .build(app)?;
    Ok(())
}
