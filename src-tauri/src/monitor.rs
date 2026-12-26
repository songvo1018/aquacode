//! Выбор монитора для окна аквариума. По умолчанию аквариум живёт на основном мониторе;
//! выбранный пользователем монитор запоминается в `monitor.txt` и применяется без перезапуска.
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use serde::Serialize;
use tauri::window::Monitor;
use tauri::{AppHandle, Emitter, Manager};

use crate::storage;
use crate::wallpaper::Control;

/// Событие для страниц: список мониторов или выбранный монитор изменились.
pub const MONITORS_EVENT: &str = "aquarium-monitors";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MonitorInfo {
    /// Устойчивый ключ выбора: имя устройства, для одинаковых имён – с номером `#2`.
    pub key: String,
    /// Системное имя: `\\.\DISPLAY1` в Windows, `Monitor #…` в macOS.
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale: f64,
    pub primary: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MonitorState {
    pub monitors: Vec<MonitorInfo>,
    /// Выбор пользователя. Пусто – автоматически, то есть основной монитор.
    /// Может указывать на отключённый монитор: тогда работает `effective`.
    pub selected: String,
    /// Монитор, на котором аквариум находится сейчас.
    pub effective: String,
    pub primary: String,
}

fn monitor_file(app: &AppHandle) -> Option<PathBuf> {
    storage::data_dir(app).ok().map(|dir| dir.join("monitor.txt"))
}

pub fn load_selection(app: &AppHandle) -> String {
    monitor_file(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .map(|text| text.trim().to_owned())
        .unwrap_or_default()
}

fn save_selection(app: &AppHandle, key: &str) {
    let Some(path) = monitor_file(app) else { return };
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    if let Err(error) = fs::write(path, key) {
        eprintln!("monitor: {error}");
    }
}

fn same_monitor(a: &Monitor, b: &Monitor) -> bool {
    a.position() == b.position() && a.size() == b.size()
}

fn base_name(monitor: &Monitor) -> String {
    match monitor.name() {
        Some(name) if !name.trim().is_empty() => name.trim().to_owned(),
        // Имени нет – координаты всё ещё дают различимый ключ; при смене разрешения он не меняется.
        _ => format!("display@{},{}", monitor.position().x, monitor.position().y),
    }
}

/// Имена мониторов уникальны не всегда (например, две одинаковые модели в macOS).
/// Первый получает имя как есть, следующие – `имя#2`, `имя#3`.
fn unique_keys(names: &[String]) -> Vec<String> {
    let mut seen: HashMap<&str, usize> = HashMap::new();
    let mut used: HashSet<String> = HashSet::new();
    names
        .iter()
        .map(|name| {
            let count = seen.entry(name.as_str()).or_insert(0);
            loop {
                *count += 1;
                let candidate = if *count == 1 { name.clone() } else { format!("{name}#{count}") };
                if used.insert(candidate.clone()) {
                    return candidate;
                }
            }
        })
        .collect()
}

/// Выбранный монитор, если он подключён; иначе основной. Пустой выбор – всегда основной.
fn effective_key(keys: &[String], selected: &str, primary: &str) -> String {
    if !selected.is_empty() && keys.iter().any(|key| key == selected) {
        selected.to_owned()
    } else {
        primary.to_owned()
    }
}

/// Все мониторы с ключами и ключ основного.
fn collect(app: &AppHandle) -> (Vec<(String, Monitor)>, String) {
    let monitors = app.available_monitors().unwrap_or_default();
    let names: Vec<String> = monitors.iter().map(base_name).collect();
    let keys = unique_keys(&names);
    let mut list: Vec<(String, Monitor)> = keys.into_iter().zip(monitors).collect();

    let primary = app
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|wanted| {
            list.iter()
                .find(|(_, monitor)| same_monitor(monitor, &wanted))
                .map(|(key, _)| key.clone())
        })
        .or_else(|| list.first().map(|(key, _)| key.clone()))
        .unwrap_or_default();

    // Основной монитор первым: так его проще найти в списке и в меню.
    if let Some(index) = list.iter().position(|(key, _)| *key == primary) {
        if index != 0 {
            let main = list.remove(index);
            list.insert(0, main);
        }
    }
    (list, primary)
}

fn build_state(list: &[(String, Monitor)], selected: &str, primary: &str) -> MonitorState {
    let effective = effective_key(&list.iter().map(|(key, _)| key.clone()).collect::<Vec<_>>(), selected, primary);
    let monitors = list
        .iter()
        .map(|(key, monitor)| {
            let size = monitor.size();
            let position = monitor.position();
            MonitorInfo {
                key: key.clone(),
                name: monitor.name().cloned().unwrap_or_default(),
                width: size.width,
                height: size.height,
                x: position.x,
                y: position.y,
                scale: monitor.scale_factor(),
                primary: key == primary,
            }
        })
        .collect();
    MonitorState { monitors, selected: selected.to_owned(), effective, primary: primary.to_owned() }
}

/// Снимок для страниц и окно, которому он соответствует.
fn resolve(app: &AppHandle, selected: &str) -> (MonitorState, Option<Monitor>) {
    let (list, primary) = collect(app);
    let state = build_state(&list, selected, &primary);
    let target = list
        .iter()
        .find(|(key, _)| *key == state.effective)
        .map(|(_, monitor)| monitor.clone())
        // Список мониторов пуст или не содержит нужного – пробуем основной напрямую.
        .or_else(|| app.primary_monitor().ok().flatten());
    (state, target)
}

/// Текущий снимок мониторов для страниц.
pub fn snapshot(app: &AppHandle, selected: &str) -> MonitorState {
    resolve(app, selected).0
}

/// Монитор, на котором должно стоять окно аквариума, и снимок состояния.
pub fn resolve_target(app: &AppHandle, selected: &str) -> (MonitorState, Option<Monitor>) {
    resolve(app, selected)
}

/// Текущий выбор пользователя из состояния приложения.
pub fn selected(app: &AppHandle) -> String {
    app.state::<Control>().monitor.lock().map(|value| value.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn list_monitors(app: AppHandle) -> MonitorState {
    snapshot(&app, &selected(&app))
}

#[tauri::command]
pub fn set_monitor(app: AppHandle, key: String) -> MonitorState {
    let wanted = key.trim().to_owned();
    let (list, _) = collect(&app);
    let known = wanted.is_empty() || list.iter().any(|(candidate, _)| *candidate == wanted);
    let state = {
        let control = app.state::<Control>();
        let mut chosen = control.monitor.lock().unwrap_or_else(|error| error.into_inner());
        if known {
            *chosen = wanted;
            save_selection(&app, &chosen);
        }
        snapshot(&app, &chosen)
    };
    let _ = app.emit(MONITORS_EVENT, state.clone());
    state
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(names: &[&str]) -> Vec<String> {
        unique_keys(&names.iter().map(|name| (*name).to_owned()).collect::<Vec<_>>())
    }

    #[test]
    fn windows_names_stay_stable() {
        assert_eq!(keys(&["\\\\.\\DISPLAY1", "\\\\.\\DISPLAY2"]), [ "\\\\.\\DISPLAY1", "\\\\.\\DISPLAY2" ]);
    }

    #[test]
    fn duplicate_names_get_distinct_keys() {
        assert_eq!(keys(&["Monitor #1", "Monitor #1", "Monitor #2"]), [ "Monitor #1", "Monitor #1#2", "Monitor #2" ]);
        // Имя, уже занятое суффиксом, не должно совпасть с ключом другого монитора
        assert_eq!(keys(&["Monitor", "Monitor", "Monitor#2"]), [ "Monitor", "Monitor#2", "Monitor#2#2" ]);
    }

    #[test]
    fn auto_and_connected_selection_use_expected_monitor() {
        let all = keys(&["\\\\.\\DISPLAY1", "\\\\.\\DISPLAY2"]);
        assert_eq!(effective_key(&all, "", "\\\\.\\DISPLAY1"), "\\\\.\\DISPLAY1");
        assert_eq!(effective_key(&all, "\\\\.\\DISPLAY2", "\\\\.\\DISPLAY1"), "\\\\.\\DISPLAY2");
    }

    #[test]
    fn missing_selected_monitor_falls_back_to_primary() {
        let all = keys(&["\\\\.\\DISPLAY1"]);
        assert_eq!(effective_key(&all, "\\\\.\\DISPLAY5", "\\\\.\\DISPLAY1"), "\\\\.\\DISPLAY1");
    }

    #[test]
    fn empty_monitor_list_is_safe() {
        assert_eq!(effective_key(&[], "", ""), "");
    }
}
