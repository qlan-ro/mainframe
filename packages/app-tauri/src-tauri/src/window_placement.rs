use serde::Deserialize;
use tauri::{utils::config::WindowConfig, Manager, Monitor};

#[derive(Deserialize)]
struct Saved {
    main: Frame,
}

#[derive(Deserialize)]
struct Frame {
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    prev_x: i32,
    prev_y: i32,
    maximized: bool,
    fullscreen: bool,
}

struct Display {
    left: i32,
    top: i32,
    width: u32,
    height: u32,
    scale: f64,
}

impl From<&Monitor> for Display {
    fn from(m: &Monitor) -> Self {
        Self {
            left: m.position().x,
            top: m.position().y,
            width: m.size().width,
            height: m.size().height,
            scale: m.scale_factor(),
        }
    }
}

impl Frame {
    fn apply(&self, config: &mut WindowConfig, screens: &[Display]) {
        let (x, y) = if self.maximized {
            (self.prev_x, self.prev_y)
        } else {
            (self.x, self.y)
        };
        config.maximized = self.maximized;
        config.fullscreen = self.fullscreen;
        // The plugin records physical pixels at the saved screen's scale, even for negative origins.
        let Some(screen) = screens.iter().find(|m| {
            x >= m.left
                && x.abs_diff(m.left) < m.width
                && y >= m.top
                && y.abs_diff(m.top) < m.height
        }) else {
            return;
        };
        if self.width == 0 || self.height == 0 {
            return;
        }
        let scale = screen.scale;
        config.width = f64::from(self.width.min(screen.width)) / scale;
        config.height = f64::from(self.height.min(screen.height)) / scale;
        let right = f64::from(screen.left) + f64::from(screen.width);
        let bottom = f64::from(screen.top) + f64::from(screen.height);
        config.x = Some((f64::from(x) / scale).min(right / scale - config.width));
        config.y = Some((f64::from(y) / scale).min(bottom / scale - config.height));
    }
}

pub(super) fn restore(app: &tauri::App, config: &mut WindowConfig) {
    let Ok(dir) = app.path().app_config_dir() else {
        return;
    };
    let Ok(data) = std::fs::read(dir.join(tauri_plugin_window_state::DEFAULT_FILENAME)) else {
        return;
    };
    let Ok(saved) = serde_json::from_slice::<Saved>(&data) else {
        return;
    };
    let Ok(monitors) = app.available_monitors() else {
        return;
    };
    saved.main.apply(
        config,
        &monitors.iter().map(Display::from).collect::<Vec<_>>(),
    );
}

pub(super) fn restoring(config: &WindowConfig) -> bool {
    config.visible && !config.fullscreen && config.x.is_some() && config.y.is_some()
}

pub(super) fn finish(window: &tauri::WebviewWindow, config: &WindowConfig) {
    if !restoring(config) {
        return;
    }
    if let Ok(ptr) = window.ns_window() {
        // AppKit sometimes constrains a new window on a large display to the smaller main screen.
        let native = unsafe { &*ptr.cast::<objc2_app_kit::NSWindow>() };
        let mut frame = native.frame();
        if frame.size.width < config.width || frame.size.height < config.height {
            frame.origin.y += frame.size.height - config.height;
            frame.size.width = config.width;
            frame.size.height = config.height;
            native.setFrame_display(frame, false);
        }
    }
    if let Err(err) = window.show().and_then(|_| window.set_focus()) {
        tracing::warn!(%err, "could not show restored window");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restores_in_points_on_each_screen_and_falls_back_when_disconnected() {
        let screens = [
            Display {
                left: 0,
                top: 0,
                width: 4000,
                height: 2600,
                scale: 2.0,
            },
            Display {
                left: -4000,
                top: -600,
                width: 4000,
                height: 1800,
                scale: 1.0,
            },
        ];
        for (x, y, w, h, placement) in [
            (-3800, -550, 1450, 900, Some((-3800., -550., 1450., 900.))),
            (240, 160, 2200, 1500, Some((120., 80., 1100., 750.))),
            (-5000, 0, 3200, 1800, None),
            (-4, -10, 1600, 800, Some((-1600., -10., 1600., 800.))),
        ] {
            let frame = Frame {
                width: w,
                height: h,
                x,
                y,
                prev_x: 0,
                prev_y: 0,
                maximized: false,
                fullscreen: false,
            };
            let mut cfg = tauri::utils::config::WindowConfig::default();
            frame.apply(&mut cfg, &screens);
            assert_eq!(
                cfg.x.zip(cfg.y).map(|(x, y)| (x, y, cfg.width, cfg.height)),
                placement
            );
        }
    }
}
