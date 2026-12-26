//! Окно за иконками рабочего стола Windows и проверка, видно ли его.
use std::error::Error;
use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::window::Monitor;
use tauri::WebviewWindow;
use windows::core::{w, BOOL};
use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{MapWindowPoints, RedrawWindow, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE};
use windows::Win32::System::Power::{
    GetSystemPowerStatus, PowerSettingRegisterNotification, DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS,
    POWERBROADCAST_SETTING, SYSTEM_POWER_STATUS,
};
use windows::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop, DESKTOP_CONTROL_FLAGS, DESKTOP_READOBJECTS};
use windows::Win32::System::SystemServices::GUID_CONSOLE_DISPLAY_STATE;
use windows::Win32::UI::WindowsAndMessaging::*;

static DISPLAY_ON: AtomicBool = AtomicBool::new(true);
/// Для замеров: рисовать, даже если обои закрыты другими окнами
static IGNORE_COVER: AtomicBool = AtomicBool::new(false);

pub fn init() {
    IGNORE_COVER.store(std::env::var_os("AQUACODE_IGNORE_COVER").is_some(), Ordering::Relaxed);
    unsafe extern "system" fn on_power(_: *const c_void, event: u32, setting: *const c_void) -> u32 {
        if event == PBT_POWERSETTINGCHANGE && !setting.is_null() {
            let state = unsafe { (*(setting as *const POWERBROADCAST_SETTING)).Data[0] };
            DISPLAY_ON.store(state != 0, Ordering::Relaxed); // 0 – выключен, 2 – притушен
        }
        0
    }
    // Подписка живёт до конца программы
    let params = Box::leak(Box::new(DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { Callback: Some(on_power), Context: null_mut() }));
    let mut handle = null_mut();
    unsafe {
        let _ = PowerSettingRegisterNotification(
            &GUID_CONSOLE_DISPLAY_STATE,
            DEVICE_NOTIFY_CALLBACK,
            HANDLE(params as *mut _ as *mut c_void),
            &mut handle,
        );
    }
}

fn hwnd(window: &WebviewWindow) -> Option<HWND> {
    let handle = HWND(window.hwnd().ok()?.0);
    unsafe { IsWindow(Some(handle)) }.as_bool().then_some(handle)
}

/// Слой между обоями и иконками. Появляется после просьбы к Проводнику.
fn find_layer() -> Option<HWND> {
    unsafe extern "system" fn visit(window: HWND, found: LPARAM) -> BOOL {
        unsafe {
            if FindWindowExW(Some(window), None, w!("SHELLDLL_DefView"), None).is_ok() {
                if let Ok(layer) = FindWindowExW(None, Some(window), w!("WorkerW"), None) {
                    *(found.0 as *mut Option<HWND>) = Some(layer);
                }
            }
        }
        true.into()
    }
    unsafe {
        let mut found: Option<HWND> = None;
        let _ = EnumWindows(Some(visit), LPARAM(&mut found as *mut _ as isize));
        // В новых сборках Windows 11 слой лежит внутри Progman
        found.or_else(|| {
            let progman = FindWindowW(w!("Progman"), None).ok()?;
            FindWindowExW(Some(progman), None, w!("WorkerW"), None).ok()
        })
    }
}

/// Прямоугольник выбранного монитора в физических координатах рабочего стола.
fn monitor_rect(monitor: &Monitor) -> RECT {
    let size = monitor.size();
    let position = monitor.position();
    RECT {
        left: position.x,
        top: position.y,
        right: position.x + size.width as i32,
        bottom: position.y + size.height as i32,
    }
}

/// Рабочая область выбранного монитора: развёрнутое окно закрывает именно её, а не весь монитор.
fn work_rect(monitor: &Monitor) -> RECT {
    let area = monitor.work_area();
    RECT {
        left: area.position.x,
        top: area.position.y,
        right: area.position.x + area.size.width as i32,
        bottom: area.position.y + area.size.height as i32,
    }
}

/// Растягивает окно на выбранный монитор, если оно стоит не так.
fn fit(window: HWND, target: Option<&Monitor>) {
    let Some(monitor) = target else { return };
    let want = monitor_rect(monitor);
    unsafe {
        let mut now = RECT::default();
        if GetWindowRect(window, &mut now).is_ok() && now == want {
            return;
        }
        let Ok(layer) = GetParent(window) else { return };
        let mut corner = [POINT { x: want.left, y: want.top }];
        MapWindowPoints(None, Some(layer), &mut corner);
        let _ = SetWindowPos(
            window, None, corner[0].x, corner[0].y, want.right - want.left, want.bottom - want.top,
            SWP_NOACTIVATE | SWP_NOZORDER,
        );
    }
}

pub fn attach(window: &WebviewWindow, target: Option<&Monitor>) -> Result<(), Box<dyn Error>> {
    let window = hwnd(window).ok_or("window is gone")?;
    unsafe {
        let progman = FindWindowW(w!("Progman"), None)?;
        SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(1), SMTO_NORMAL, 1000, None);
        let layer = find_layer().ok_or("desktop layer not found")?;
        // Без остатков рамки: иначе система скругляет верхние углы
        SetWindowLongPtrW(window, GWL_STYLE, (WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS).0 as isize);
        SetParent(window, Some(layer))?;
        let _ = SetWindowPos(
            window, None, 0, 0, 0, 0,
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
        );
    }
    fit(window, target);
    Ok(())
}

pub fn show(window: &WebviewWindow) {
    if let Some(window) = hwnd(window) {
        unsafe { let _ = ShowWindow(window, SW_SHOWNOACTIVATE); }
    }
}

/// Следит за размером и выбранным монитором. false – окно пропало вместе с Проводником.
pub fn keep(window: &WebviewWindow, target: Option<&Monitor>) -> bool {
    let Some(window) = hwnd(window) else { return false };
    if unsafe { GetParent(window) }.is_err() {
        return false;
    }
    fit(window, target);
    true
}

pub fn visible(_: &WebviewWindow, target: Option<&Monitor>) -> bool {
    DISPLAY_ON.load(Ordering::Relaxed) && !locked() && (IGNORE_COVER.load(Ordering::Relaxed) || !covered(target))
}

/// Работа от батареи: 0 – от батареи, 1 – от сети, 255 – неизвестно.
pub fn on_battery() -> bool {
    let mut status = SYSTEM_POWER_STATUS::default();
    unsafe { GetSystemPowerStatus(&mut status) }.is_ok() && status.ACLineStatus == 0
}

/// На экране блокировки рабочий стол ввода обычной программе недоступен.
fn locked() -> bool {
    unsafe {
        match OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_READOBJECTS) {
            Ok(desktop) => {
                let _ = CloseDesktop(desktop);
                false
            }
            Err(_) => true,
        }
    }
}

struct Cover {
    work: RECT,
    found: bool,
}

/// Есть ли окно, закрывающее всю рабочую область выбранного монитора.
fn covered(target: Option<&Monitor>) -> bool {
    unsafe extern "system" fn visit(window: HWND, data: LPARAM) -> BOOL {
        let cover = unsafe { &mut *(data.0 as *mut Cover) };
        cover.found = unsafe { hides(window, &cover.work) };
        (!cover.found).into()
    }
    let Some(monitor) = target else { return true };
    let mut cover = Cover { work: work_rect(monitor), found: false };
    unsafe { let _ = EnumWindows(Some(visit), LPARAM(&mut cover as *mut _ as isize)); }
    cover.found
}

unsafe fn hides(window: HWND, work: &RECT) -> bool {
    unsafe {
        if !IsWindowVisible(window).as_bool() || IsIconic(window).as_bool() {
            return false;
        }
        // Прозрачные для мыши накладки и служебные окна обои не закрывают
        let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
        if style & (WS_EX_TRANSPARENT.0 | WS_EX_TOOLWINDOW.0) != 0 {
            return false;
        }
        let mut rect = RECT::default();
        let bounds = DwmGetWindowAttribute(
            window, DWMWA_EXTENDED_FRAME_BOUNDS, &mut rect as *mut _ as *mut c_void, size_of::<RECT>() as u32,
        );
        if bounds.is_err() || rect.left > work.left || rect.top > work.top || rect.right < work.right || rect.bottom < work.bottom {
            return false;
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut c_void, 4);
        if cloaked != 0 {
            return false;
        }
        let mut name = [0u16; 32];
        let length = GetClassNameW(window, &mut name) as usize;
        !matches!(String::from_utf16_lossy(&name[..length]).as_str(), "Progman" | "WorkerW")
    }
}

/// Просит слой заново нарисовать обычные обои.
pub fn restore() {
    if let Some(layer) = find_layer() {
        unsafe { let _ = RedrawWindow(Some(layer), None, None, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN); }
    }
}
