//! Opening and quitting the helper through Launch Services.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2_app_kit::{NSRunningApplication, NSWorkspace, NSWorkspaceOpenConfiguration};
use objc2_foundation::{NSArray, NSError, NSString, NSURL};

use super::supervisor::{Helper, Launcher};
use crate::daemon_place::DaemonPlace;

const IN_THIS_APP: &str = "../Helpers/Mainframe Computer Use.app";
/// The first open after an update waits while macOS checks the signature.
const OPEN_TIMEOUT: Duration = Duration::from_secs(60);

/// Where the helper is, whether or not it is there.
pub(super) fn helper_app() -> PathBuf {
    // For a development build of the helper, which only a development build of
    // the app may start.
    #[cfg(debug_assertions)]
    if let Some(path) = std::env::var_os("MAINFRAME_COMPUTER_HELPER_PATH") {
        return PathBuf::from(path);
    }
    let folder = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .unwrap_or_default();
    let path = folder.join(IN_THIS_APP);
    path.canonicalize().unwrap_or(path)
}

pub(super) struct MacLauncher {
    app: PathBuf,
}

impl MacLauncher {
    pub(super) fn new() -> Self {
        Self { app: helper_app() }
    }
}

/// The helper listens in the daemon's data folder.
fn arguments(daemon: &DaemonPlace) -> [String; 4] {
    let data = &daemon.data_dir;
    let data = std::path::absolute(data).unwrap_or_else(|_| data.clone());
    [
        "--data-dir".into(),
        data.to_string_lossy().into_owned(),
        "--app-pid".into(),
        std::process::id().to_string(),
    ]
}

impl Launcher for MacLauncher {
    fn is_installed(&self) -> bool {
        self.app.join("Contents/Info.plist").is_file()
    }

    fn launch(&self) -> Result<Box<dyn Helper>, String> {
        let options = NSWorkspaceOpenConfiguration::configuration();
        let arguments: Vec<_> = arguments(&crate::daemon_place())
            .iter()
            .map(|argument| NSString::from_str(argument))
            .collect();
        options.setArguments(&NSArray::from_retained_slice(&arguments));
        options.setActivates(false);
        options.setAddsToRecentItems(false);
        // Another Mainframe with its own data folder may run its own helper.
        options.setCreatesNewApplicationInstance(true);
        open(&self.app, &options).map(|app| Box::new(app) as Box<dyn Helper>)
    }
}

/// Opening a helper that runs makes it show its setup window.
pub(super) fn show_setup() -> Result<(), String> {
    let options = NSWorkspaceOpenConfiguration::configuration();
    options.setActivates(true);
    options.setAddsToRecentItems(false);
    open(&helper_app(), &options).map(|_| ())
}

fn open(
    app: &Path,
    options: &NSWorkspaceOpenConfiguration,
) -> Result<Retained<NSRunningApplication>, String> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(&app.to_string_lossy()));
    let (sender, opened) = mpsc::channel();
    let done = RcBlock::new(move |app: *mut NSRunningApplication, error: *mut NSError| {
        // SAFETY: AppKit passes an object it owns, or nil.
        let result = match unsafe { (Retained::retain(app), error.as_ref()) } {
            (Some(app), _) => Ok(app),
            (None, Some(error)) => Err(error.localizedDescription().to_string()),
            (None, None) => Err("macOS gave no reason".to_owned()),
        };
        /* expected */
        let _ = sender.send(result); // Nobody waits any more after the timeout.
    });
    NSWorkspace::sharedWorkspace().openApplicationAtURL_configuration_completionHandler(
        &url,
        options,
        Some(&done),
    );
    opened
        .recv_timeout(OPEN_TIMEOUT)
        .map_err(|_| "macOS did not open it in time".to_owned())?
}

impl Helper for Retained<NSRunningApplication> {
    fn has_ended(&self) -> bool {
        self.isTerminated()
    }

    fn quit(&self) {
        if !self.terminate() {
            tracing::warn!("the Computer Use helper could not be asked to quit");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::arguments;
    use crate::daemon_place::tests::Home;

    #[test]
    fn the_helper_gets_the_data_folder_the_config_file_names() {
        let home = Home::with_config(r#"{"dataDir":"{data}"}"#);
        let arguments = arguments(&home.place());
        assert_eq!(arguments[0], "--data-dir");
        assert_eq!(arguments[1], home.data_dir.to_string_lossy());
    }
}
