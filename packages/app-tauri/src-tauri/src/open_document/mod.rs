//! Opens a file or folder of a project in another app.
//!
//! The project can come from anyone, so nothing in it may decide that something
//! runs. Only known types open, judged by the real file behind a link.

mod kinds;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(test)]
mod tests;

use kinds::Kind;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug)]
struct Target {
    path: PathBuf,
    kind: Kind,
}

/// Opens `path`, or says in words for the person why not.
pub(crate) fn open(path: &str) -> Result<(), String> {
    let home = dirs::home_dir().ok_or("Mainframe can't find your home folder.")?;
    let target = resolve(path, &home).inspect_err(|reason| {
        tracing::warn!(reason, "refused to open a file in another app");
    })?;
    launch(&target)
}

fn resolve(clicked: &str, home: &Path) -> Result<Target, String> {
    let clicked = Path::new(clicked);
    let shown = name_of(clicked);
    let path = std::fs::canonicalize(clicked).map_err(|e| format!("Can't find {shown}: {e}"))?;
    let home =
        std::fs::canonicalize(home).map_err(|e| format!("Can't read your home folder: {e}"))?;
    if !path.starts_with(home) {
        return Err(format!("{shown} is outside your home folder."));
    }
    let meta = std::fs::metadata(&path).map_err(|e| format!("Can't read {shown}: {e}"))?;
    let real = name_of(&path);
    if meta.is_dir() {
        if is_package(&path) {
            return Err(format!(
                "{real} is an app or a package, not a plain folder."
            ));
        }
        let kind = Kind::Folder;
        return Ok(Target { path, kind });
    }
    if !meta.is_file() {
        return Err(format!("{real} is not a regular file."));
    }
    let extension = extension_of(&path);
    if extension != extension_of(clicked) {
        return Err(format!(
            "{shown} is a link to {real}, a file of another type."
        ));
    }
    if is_alias(&path) {
        return Err(format!(
            "{real} is an alias. Open the original file instead."
        ));
    }
    if is_program(&meta) {
        return Err(format!(
            "{real} is marked as a program, and opening it could run it."
        ));
    }
    let extension = extension
        .ok_or_else(|| format!("{real} has no file extension, so its type isn't known."))?;
    let kind = Kind::of(&extension).ok_or_else(|| {
        format!("Mainframe opens only documents, media and source files, not .{extension} files.")
    })?;
    Ok(Target { path, kind })
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or(path.as_os_str())
        .to_string_lossy()
        .into_owned()
}

fn extension_of(path: &Path) -> Option<String> {
    let extension = path.extension()?.to_string_lossy().to_lowercase();
    (!extension.is_empty()).then_some(extension)
}

#[cfg(unix)]
fn is_program(meta: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    meta.permissions().mode() & 0o111 != 0
}

#[cfg(not(unix))]
fn is_program(_meta: &std::fs::Metadata) -> bool {
    false
}

#[cfg(target_os = "macos")]
use macos::{is_alias, is_package};

#[cfg(not(target_os = "macos"))]
fn is_alias(_path: &Path) -> bool {
    false
}

#[cfg(not(target_os = "macos"))]
fn is_package(_path: &Path) -> bool {
    false
}

#[cfg(target_os = "macos")]
fn launch(target: &Target) -> Result<(), String> {
    let app = macos::application(target)?;
    let output = Command::new("/usr/bin/open")
        .arg("-a")
        .arg(app)
        .arg(&target.path)
        .output()
        .map_err(|e| format!("Starting the app failed: {e}"))?;
    if output.status.success() {
        return Ok(());
    }
    let why = String::from_utf8_lossy(&output.stderr);
    Err(format!(
        "The app didn't open {}: {}",
        name_of(&target.path),
        why.trim()
    ))
}

#[cfg(not(target_os = "macos"))]
fn launch(target: &Target) -> Result<(), String> {
    let program = match target.kind {
        _ if cfg!(not(windows)) => "xdg-open",
        // Windows runs some source files, such as .js, when they are opened.
        Kind::Text => "notepad",
        Kind::Document | Kind::Folder => "explorer",
    };
    Command::new(program)
        .arg(&target.path)
        .spawn()
        .map(drop)
        .map_err(|e| format!("Starting {program} failed: {e}"))
}
