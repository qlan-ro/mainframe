#[tauri::command]
pub fn set_sidebar_material(
    window: tauri::WebviewWindow,
    width: f64,
    dark: bool,
) -> Result<(), String> {
    if window.label() != "main" || !width.is_finite() || width < 0.0 {
        return Err("Invalid sidebar material request".into());
    }
    #[cfg(target_os = "macos")]
    return macos::apply(window, width, dark);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = dark;
        Err("Sidebar material requires macOS".into())
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use objc2::{MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{
        NSAutoresizingMaskOptions, NSControl, NSView, NSWindow, NSWindowOrderingMode,
    };
    use raw_window_handle::{AppKitWindowHandle, WindowHandle};
    use std::ptr::NonNull;
    use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial};

    const SIDEBAR_TAG: isize = 0x4d465342;

    pub fn apply(window: tauri::WebviewWindow, width: f64, dark: bool) -> Result<(), String> {
        let main = MainThreadMarker::new().ok_or("Sidebar material requires the main thread")?;
        let pointer = window.ns_window().map_err(|e| e.to_string())?;
        // Tauri owns this NSWindow for the lifetime of the synchronous main-thread command.
        let native = unsafe { &*pointer.cast::<NSWindow>() };
        let content = native
            .contentView()
            .ok_or("Window content is unavailable")?;
        let existing = content.viewWithTag(SIDEBAR_TAG);
        if width == 0.0 {
            if let Some(view) = existing {
                view.removeFromSuperview();
            }
            let shade = if dark { 29 } else { 250 };
            return window
                .set_background_color(Some(tauri::window::Color(shade, shade, shade, 255)))
                .map_err(|e| e.to_string());
        }
        let mut frame = content.bounds();
        frame.size.width = width.min(frame.size.width);
        if let Some(view) = existing {
            view.setFrame(frame);
            return Ok(());
        } else {
            let host = NSControl::initWithFrame(NSControl::alloc(main), frame);
            host.setTag(SIDEBAR_TAG);
            host.setAutoresizingMask(NSAutoresizingMaskOptions::ViewHeightSizable);
            let view: &NSView = &host;
            let raw = AppKitWindowHandle::new(NonNull::from(view).cast());
            // The retained host outlives the borrowed handle and AppKit retains its effect subview.
            let handle = unsafe { WindowHandle::borrow_raw(raw.into()) };
            apply_vibrancy(handle, NSVisualEffectMaterial::Sidebar, None, None)
                .map_err(|e| e.to_string())?;
            content.addSubview_positioned_relativeTo(&host, NSWindowOrderingMode::Below, None);
        }
        window
            .set_background_color(Some(tauri::window::Color(0, 0, 0, 0)))
            .map_err(|e| e.to_string())
    }
}
