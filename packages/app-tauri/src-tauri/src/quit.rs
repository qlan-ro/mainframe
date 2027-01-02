use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent};

use crate::personal_worker::PersonalWorkers;
use crate::{daemon_port, presence, PreviewManager, TerminalManager, DAEMON};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod question;
#[cfg(target_os = "macos")]
pub use macos::install_native_quit;

/// WebKit writes local storage to disk about half a second after the page saves, and loses it if the app ends first.
const LAST_SAVE: Duration = Duration::from_secs(1);

#[repr(u8)]
#[derive(Clone, Copy)]
enum Phase {
    Running,
    Stopping,
    NativeStopping,
    Ready,
}

enum Request {
    Start,
    Defer,
    DeferNative,
    Allow,
}

struct Shutdown(AtomicU8);

impl Shutdown {
    const fn new() -> Self {
        Self(AtomicU8::new(Phase::Running as u8))
    }

    fn request(&self, native: bool) -> Request {
        let next = if native {
            Phase::NativeStopping
        } else {
            Phase::Stopping
        };
        match self.0.compare_exchange(
            Phase::Running as u8,
            next as u8,
            Ordering::AcqRel,
            Ordering::Acquire,
        ) {
            Ok(_) => Request::Start,
            Err(phase) if phase == Phase::NativeStopping as u8 => Request::DeferNative,
            Err(phase) if phase == Phase::Ready as u8 => Request::Allow,
            Err(_) => Request::Defer,
        }
    }

    #[cfg(target_os = "macos")]
    fn begun(&self) -> bool {
        self.0.load(Ordering::Acquire) != Phase::Running as u8
    }

    fn finish(&self) {
        self.0.store(Phase::Ready as u8, Ordering::Release);
    }
}

static SHUTDOWN: Shutdown = Shutdown::new();

#[derive(Clone, Copy)]
enum Exit {
    Quit(i32),
    Restart,
    #[cfg(target_os = "macos")]
    Native,
}

pub fn on_run_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::ExitRequested { code, api, .. } if code != Some(tauri::RESTART_EXIT_CODE) => {
            match SHUTDOWN.request(false) {
                Request::Start => {
                    api.prevent_exit();
                    start(app, Exit::Quit(code.unwrap_or(0)));
                }
                Request::Defer | Request::DeferNative => api.prevent_exit(),
                Request::Allow => {}
            }
        }
        RunEvent::Exit => {
            // An exit that bypasses ExitRequested cannot wait for graceful shutdown here.
            DAEMON.close();
            if let Some(daemon) = DAEMON.get() {
                daemon.kill_now();
            }
            if let Some(manager) = app.try_state::<PreviewManager>() {
                manager.kill_all();
            }
            close_personal_worker_forwards(app);
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => crate::main_window::bring_forward(app),
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => crate::app_links::opened(app, &urls),
        _ => {}
    }
}

/// The answer to "Quit now", and a quit that stops nothing.
#[tauri::command]
pub fn quit_now(app: AppHandle) {
    if matches!(SHUTDOWN.request(false), Request::Start) {
        start(&app, Exit::Quit(0));
    }
}

pub fn restart(app: &AppHandle) {
    // Tauri's restart exit cannot be prevented, so drain before requesting it.
    if matches!(SHUTDOWN.request(false), Request::Start) {
        start(app, Exit::Restart);
    }
}

fn start(app: &AppHandle, exit: Exit) {
    for window in app.webview_windows().into_values() {
        if let Err(error) = window.hide() {
            tracing::warn!(%error, "could not hide window on quit");
        }
    }
    let supervisor_app = app.clone();
    if let Err(error) = std::thread::Builder::new()
        .name("quit-supervisor".into())
        .spawn(move || {
            let worker_app = supervisor_app.clone();
            let result = supervise(Duration::from_secs(13), move || {
                if let Some(followed) = worker_app.try_state::<Arc<presence::remote::Followed>>() {
                    followed.leave();
                }
                stop_daemon();
                if let Some(manager) = worker_app.try_state::<TerminalManager>() {
                    manager.kill_all();
                }
                close_personal_worker_forwards(&worker_app);
            });
            if !matches!(result, Ok(Ok(()))) {
                tracing::warn!(?result, "quit cleanup did not complete");
                emergency_stop();
            }
            finish(&supervisor_app, exit);
        })
    {
        tracing::warn!(%error, "could not start quit supervisor");
        emergency_stop();
        finish(app, exit);
    }
}

/// Returns when `cleanup` ends or `deadline` passes, and never before `LAST_SAVE`.
fn supervise(
    deadline: Duration,
    cleanup: impl FnOnce() + Send + 'static,
) -> std::io::Result<Result<(), RecvTimeoutError>> {
    let began = Instant::now();
    let (done, finished) = mpsc::channel();
    let result = std::thread::Builder::new()
        .name("quit-cleanup".into())
        .spawn(move || {
            cleanup();
            let _ = done.send(());
        })
        .map(|_| finished.recv_timeout(deadline));
    std::thread::sleep(LAST_SAVE.saturating_sub(began.elapsed()));
    result
}

fn emergency_stop() {
    DAEMON.close();
    if let Some(daemon) = DAEMON.get() {
        daemon.kill_now();
    }
}

fn finish(app: &AppHandle, exit: Exit) {
    SHUTDOWN.finish();
    match exit {
        Exit::Quit(code) => app.exit(code),
        Exit::Restart => app.request_restart(),
        #[cfg(target_os = "macos")]
        Exit::Native => macos::complete_quit(app),
    }
}

/// Leaves workers running on their servers; only this Mac's forwards close.
fn close_personal_worker_forwards(app: &AppHandle) {
    if let Some(workers) = app.try_state::<PersonalWorkers>() {
        workers.sessions().kill_all_now();
    }
}

fn stop_daemon() {
    if let Err(error) = presence::post_state_sync(daemon_port(), presence::Presence::Idle) {
        tracing::warn!(%error, "quit-path idle presence report failed");
    }
    // A launch still waiting for the login-shell env must not spawn after this.
    DAEMON.close();
    if let Some(daemon) = DAEMON.get() {
        daemon.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repeated_native_quit_shares_the_first_reply() {
        let shutdown = Shutdown::new();
        assert!(matches!(shutdown.request(true), Request::Start));
        assert!(matches!(shutdown.request(true), Request::DeferNative));
        assert!(matches!(shutdown.request(false), Request::DeferNative));
        shutdown.finish();
        assert!(matches!(shutdown.request(true), Request::Allow));
    }

    #[test]
    fn native_quit_does_not_replace_an_in_progress_restart() {
        let shutdown = Shutdown::new();
        assert!(matches!(shutdown.request(false), Request::Start));
        assert!(matches!(shutdown.request(true), Request::Defer));
        shutdown.finish();
        assert!(matches!(shutdown.request(false), Request::Allow));
    }

    #[test]
    fn quit_lasts_long_enough_for_webkit_to_write_the_last_save() {
        let began = Instant::now();
        assert_eq!(supervise(Duration::from_secs(13), || {}).unwrap(), Ok(()));
        assert!(began.elapsed() >= Duration::from_secs(1));
    }

    #[test]
    fn a_slow_daemon_stop_does_not_make_the_quit_wait_again() {
        let began = Instant::now();
        let stop = || std::thread::sleep(Duration::from_millis(1100));
        assert_eq!(supervise(Duration::from_secs(13), stop).unwrap(), Ok(()));
        assert!(began.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn supervisor_observes_worker_panic_instead_of_waiting_forever() {
        assert_eq!(
            supervise(Duration::from_secs(5), || panic!("test cleanup panic")).unwrap(),
            Err(RecvTimeoutError::Disconnected),
        );
    }

    #[test]
    fn supervisor_deadline_does_not_wait_for_a_stalled_worker() {
        let (release, blocked) = std::sync::mpsc::channel();
        let (returned, wait_for_worker) = std::sync::mpsc::channel();
        let result = supervise(Duration::from_millis(20), move || {
            blocked.recv().unwrap();
            returned.send(()).unwrap();
        });
        assert_eq!(result.unwrap(), Err(RecvTimeoutError::Timeout));
        release.send(()).unwrap();
        wait_for_worker
            .recv_timeout(Duration::from_secs(2))
            .unwrap();
    }
}
