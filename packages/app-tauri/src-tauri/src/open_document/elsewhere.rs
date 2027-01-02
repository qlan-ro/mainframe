//! Opening on Linux and Windows. Compiled for tests on macOS too.
#![cfg_attr(target_os = "macos", allow(dead_code))]

use super::{name_of, Kind, Target};
use std::ffi::OsString;
use std::process::Command;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum System {
    Linux,
    Windows,
}

pub(super) struct Launcher {
    pub(super) program: &'static str,
    pub(super) arguments: Vec<OsString>,
}

pub(super) fn launch(target: &Target) -> Result<(), String> {
    if cfg!(windows) {
        let found = launcher(System::Windows, target, || None)?;
        // `explorer` ends with an error code even when it opened the file.
        return start(&found).map(drop);
    }
    let found = launcher(System::Linux, target, text_editor)?;
    run(found, Duration::from_secs(2))
}

/// The default app for a source file can be one that runs it, so those go to
/// the text editor by name.
pub(super) fn launcher(
    system: System,
    target: &Target,
    text_editor: impl FnOnce() -> Option<String>,
) -> Result<Launcher, String> {
    let (program, editor) = match (system, target.kind) {
        (System::Windows, Kind::Text) => ("notepad", None),
        (System::Windows, _) => ("explorer", None),
        (System::Linux, Kind::Text) => {
            let editor = text_editor().ok_or_else(|| {
                let name = name_of(&target.path);
                format!("No text editor is set up to open {name}.")
            })?;
            ("gtk-launch", Some(editor.into()))
        }
        (System::Linux, _) => ("xdg-open", None),
    };
    let file = target.path.clone().into_os_string();
    let arguments = editor.into_iter().chain([file]).collect();
    Ok(Launcher { program, arguments })
}

fn text_editor() -> Option<String> {
    let asked = Command::new("xdg-mime")
        .args(["query", "default", "text/plain"])
        .output()
        .ok()?;
    let name = String::from_utf8(asked.stdout).ok()?.trim().to_owned();
    (asked.status.success() && !name.is_empty()).then_some(name)
}

fn start(launcher: &Launcher) -> Result<std::process::Child, String> {
    Command::new(launcher.program)
        .args(&launcher.arguments)
        .spawn()
        .map_err(|e| format!("Starting {} failed: {e}", launcher.program))
}

/// Reports a launcher that fails within `patience`. Some stay until the app closes.
pub(super) fn run(launcher: Launcher, patience: Duration) -> Result<(), String> {
    let mut child = start(&launcher)?;
    let (ended, end) = std::sync::mpsc::channel();
    std::thread::spawn(move || ended.send(child.wait()));
    let program = launcher.program;
    match end.recv_timeout(patience) {
        Ok(Ok(status)) if !status.success() => Err(format!(
            "No app opened the file: {program} failed ({status})."
        )),
        Ok(Err(e)) => Err(format!("{program} failed: {e}")),
        _ => Ok(()),
    }
}
