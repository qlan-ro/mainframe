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

impl Display {
    fn overlap(&self, x: i32, y: i32, width: u32, height: u32) -> i64 {
        let shared = |a: i32, a_len: u32, b: i32, b_len: u32| {
            let end = (i64::from(a) + i64::from(a_len)).min(i64::from(b) + i64::from(b_len));
            (end - i64::from(a.max(b))).max(0)
        };
        shared(x, width, self.left, self.width) * shared(y, height, self.top, self.height)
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
        // Mixed scales can make two screens' pixels overlap, so both can hold the corner.
        let area = |m: &Display| m.overlap(x, y, self.width, self.height);
        let Some(screen) = screens
            .iter()
            .rev()
            .max_by_key(|m| (m.overlap(x, y, 1, 1), area(m)))
            .filter(|m| area(m) > 0)
        else {
            return;
        };
        let scale = screen.scale;
        config.width = f64::from(self.width.min(screen.width)) / scale;
        config.height = f64::from(self.height.min(screen.height)) / scale;
        let right = f64::from(screen.left) + f64::from(screen.width);
        let bottom = f64::from(screen.top) + f64::from(screen.height);
        let fit = |start: i32, edge: i32, last: f64| {
            (f64::from(start) / scale)
                .min(last)
                .max(f64::from(edge) / scale)
        };
        config.x = Some(fit(x, screen.left, right / scale - config.width));
        config.y = Some(fit(y, screen.top, bottom / scale - config.height));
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
        let both = &screens[..];
        let main = &screens[..1];
        let laptop_and_external =
            &[(0, 3024, 1964, 2.0), (1512, 1920, 1080, 1.0)].map(|(left, width, height, scale)| {
                Display {
                    left,
                    top: 0,
                    width,
                    height,
                    scale,
                }
            })[..];
        for (x, y, w, h, connected, placement) in [
            (
                -3800,
                -550,
                1450,
                900,
                both,
                Some((-3800., -550., 1450., 900.)),
            ),
            (240, 160, 2200, 1500, both, Some((120., 80., 1100., 750.))),
            (-4, -10, 1600, 800, both, Some((-1600., -10., 1600., 800.))),
            (-3800, -550, 1450, 900, main, None),
            (
                1700,
                100,
                1450,
                900,
                laptop_and_external,
                Some((1700., 100., 1450., 900.)),
            ),
            (-8, 160, 2200, 1500, main, Some((0., 80., 1100., 750.))),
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
            frame.apply(&mut cfg, connected);
            assert_eq!(
                cfg.x.zip(cfg.y).map(|(x, y)| (x, y, cfg.width, cfg.height)),
                placement
            );
        }
    }
}
