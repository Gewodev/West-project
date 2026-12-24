use std::sync::Mutex;
use tauri::{Manager, PhysicalPosition, WebviewWindow};

#[cfg(windows)]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: *mut core::ffi::c_void,
        dwattribute: u32,
        pvattribute: *const core::ffi::c_void,
        cbattribute: u32,
    ) -> i32;
}

#[cfg(windows)]
fn fit_native_surface(timer: &WebviewWindow) {
    let Ok(handle) = timer.hwnd() else { return; };
    let Ok(size) = timer.outer_size() else { return; };
    let radius = (12.0 * timer.scale_factor().unwrap_or(1.0)).round() as i32;
    let hwnd = handle.0 as usize;
    let _ = timer.run_on_main_thread(move || unsafe {
        use windows_sys::Win32::{Graphics::Gdi::*, UI::WindowsAndMessaging::*};
        let hwnd = hwnd as *mut core::ffi::c_void;
        if IsWindow(hwnd) == 0 {
            return;
        }
        // Tao keeps caption styles on some Windows configurations while masking
        // the non-client area. Remove those styles for this tool window only.
        let frame = (WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX) as isize;
        let edges = (WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_DLGMODALFRAME | WS_EX_STATICEDGE) as isize;
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let extended = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if style & frame != 0 || extended & edges != 0 {
            SetWindowLongPtrW(hwnd, GWL_STYLE, style & !frame);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, extended & !edges);
            SetWindowPos(hwnd, std::ptr::null_mut(), 0, 0, 0, 0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }
        // The small frameless window has no native frame for DWM to round.
        // Use one physical clip so the webview cannot show through the corners.
        const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
        let pref: u32 = 1;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&pref as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        let region = CreateRoundRectRgn(
            0, 0, size.width as i32 + 1, size.height as i32 + 1, radius * 2, radius * 2,
        );
        if !region.is_null() && SetWindowRgn(hwnd, region, 1) == 0 {
            DeleteObject(region);
        }
    });
}

const LABEL: &str = "floating-timer";
const WIDTH: f64 = 176.;
const HEIGHT: f64 = 104.;
// One lifecycle for both the study button and the timer's X. Never create while
// destruction is still queued on the native event loop.
static LIFECYCLE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static LAST_POSITION: Mutex<Option<(i32, i32)>> = Mutex::new(None);

fn remember_position(timer: &WebviewWindow) {
    if let Ok(pos) = timer.outer_position() {
        if let Ok(mut guard) = LAST_POSITION.lock() {
            *guard = Some((pos.x, pos.y));
        }
    }
}

type Area = (i32, i32, i32, i32); // izquierda, arriba, derecha, abajo

fn work_area(monitor: &tauri::Monitor) -> Area {
    let area = monitor.work_area();
    (area.position.x, area.position.y, area.position.x + area.size.width as i32, area.position.y + area.size.height as i32)
}

/// Deja la ventana entera dentro del monitor que más la contiene o, si ya no está
/// en ninguno (se desconectó una pantalla), dentro del más cercano.
fn keep_visible((x, y): (i32, i32), (w, h): (i32, i32), areas: &[Area]) -> (i32, i32) {
    let best = areas.iter().min_by_key(|(left, top, right, bottom)| {
        let across = ((x + w).min(*right) - x.max(*left)).max(0) as i64;
        let down = ((y + h).min(*bottom) - y.max(*top)).max(0) as i64;
        let dx = ((x + w / 2) - (left + right) / 2) as i64;
        let dy = ((y + h / 2) - (top + bottom) / 2) as i64;
        (-(across * down), dx * dx + dy * dy)
    });
    let Some(&(left, top, right, bottom)) = best else { return (x, y); };
    (x.min(right - w).max(left), y.min(bottom - h).max(top))
}

/// La última posición de la sesión o, la primera vez, la esquina inferior derecha
/// de la pantalla donde está West.
fn place(timer: &WebviewWindow, main: &WebviewWindow) {
    let areas: Vec<Area> = timer.available_monitors().unwrap_or_default().iter().map(work_area).collect();
    // Antes de mostrarse, el sistema puede informar un tamaño vacío.
    let scale = main.scale_factor().unwrap_or(1.0);
    let shown = timer.outer_size().unwrap_or_default();
    let size = ((shown.width as i32).max((WIDTH * scale) as i32), (shown.height as i32).max((HEIGHT * scale) as i32));
    let last = LAST_POSITION.lock().ok().and_then(|guard| *guard);
    let wanted = last.or_else(|| {
        let monitor = main.current_monitor().ok().flatten()?;
        let (_, _, right, bottom) = work_area(&monitor);
        let margin = (24.0 * monitor.scale_factor()).round() as i32;
        Some((right - size.0 - margin, bottom - size.1 - margin))
    });
    if let Some(wanted) = wanted {
        let (x, y) = keep_visible(wanted, size, &areas);
        let _ = timer.set_position(PhysicalPosition::new(x, y));
    }
}

async fn destroy(app: &tauri::AppHandle) -> Result<(), String> {
    let Some(timer) = app.get_webview_window(LABEL) else { return Ok(()); };
    remember_position(&timer);
    timer.destroy().map_err(|e| e.to_string())?;
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        while app.get_webview_window(LABEL).is_some() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }).await.map_err(|_| "El contador no terminó de cerrarse. Vuelve a intentarlo.".to_string())
}

#[tauri::command]
pub async fn close_floating_timer(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" && window.label() != LABEL {
        return Err("Esta ventana no puede cerrar el contador.".into());
    }
    let _guard = LIFECYCLE.lock().await;
    destroy(window.app_handle()).await
}

#[tauri::command]
pub async fn toggle_floating_timer(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" { return Err("Solo disponible en Estudio.".into()); }
    let _guard = LIFECYCLE.lock().await;
    let app = window.app_handle();
    if app.get_webview_window(LABEL).is_some() {
        destroy(app).await?;
        return Ok(false);
    }
    let builder = tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App("/".into()))
        .title("Temporizador")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .minimizable(false)
        .maximizable(false)
        // The timer already paints an opaque background. A transparent native
        // surface adds an unnecessary composition path over a fullscreen window.
        .transparent(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // Independent tool surface: clicks and dragging must not activate the
        // main window or steal keyboard focus from the user's current app.
        .focused(false)
        .focusable(false)
        .visible(false);
    let timer = builder.build().map_err(|e| e.to_string())?;

    #[cfg(windows)]
    {
        let frame_window = timer.clone();
        let _ = timer.run_on_main_thread(move || {
            if let Err(error) = crate::preserve_window_frame(&frame_window, true) {
                eprintln!("No se pudo fijar el marco del temporizador: {error}");
            }
        });
    }

    place(&timer, &window);

    let track_win = timer.clone();
    timer.on_window_event(move |event| {
        match event {
            tauri::WindowEvent::Moved(pos) => {
                if let Ok(mut guard) = LAST_POSITION.lock() {
                    *guard = Some((pos.x, pos.y));
                }
            }
            // Al pasar a una pantalla con otra escala, el tamaño nuevo llega después del aviso.
            tauri::WindowEvent::ScaleFactorChanged { .. } | tauri::WindowEvent::Resized(_) => {
                #[cfg(windows)]
                fit_native_surface(&track_win);
            }
            _ => {}
        }
    });

    #[cfg(windows)]
    fit_native_surface(&timer);

    if let Err(error) = timer.show() {
        let _ = destroy(app).await;
        return Err(error.to_string());
    }
    #[cfg(windows)]
    fit_native_surface(&timer);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::keep_visible;

    #[test]
    fn stays_on_the_monitor_that_holds_most_of_it() {
        let size = (176, 104);
        let left = (0, 0, 1920, 1032);
        let right = (1920, 0, 3840, 1080);
        assert_eq!(keep_visible((500, 300), size, &[left, right]), (500, 300));
        // Sobre la barra de tareas y asomando por el borde.
        assert_eq!(keep_visible((-40, 1000), size, &[left, right]), (0, 928));
        // Entre dos pantallas gana la que tiene más, no siempre la principal.
        assert_eq!(keep_visible((1880, 200), size, &[left, right]), (1920, 200));
        // La segunda pantalla se desconectó.
        assert_eq!(keep_visible((3500, 700), size, &[left]), (1744, 700));
        assert_eq!(keep_visible((10, 10), size, &[]), (10, 10));
    }
}
