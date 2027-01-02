use std::path::Path;

/// Validates that `path` canonicalizes to somewhere under the user home dir.
fn validate_under_home(path: &str) -> Result<std::path::PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "cannot determine home directory".to_string())?;
    let canonical = std::fs::canonicalize(path)
        .map_err(|e| format!("cannot resolve path '{}': {e}", path))?;
    if !canonical.starts_with(&home) {
        return Err(format!("path '{}' is outside the home directory", path));
    }
    Ok(canonical)
}

/// Reveal `path` in the system file manager:
///   macOS  → `open -R <path>`
///   Windows → `explorer /select,<path>`
///   Linux   → `xdg-open <parent-dir>`
#[tauri::command]
pub fn show_item_in_folder(path: String) -> Result<(), String> {
    let canonical = validate_under_home(&path)?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&canonical)
            .spawn()
            .map_err(|e| format!("open -R failed: {e}"))?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", canonical.display()))
            .spawn()
            .map_err(|e| format!("explorer failed: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        let parent = canonical
            .parent()
            .unwrap_or(Path::new("/"))
            .to_string_lossy()
            .to_string();
        std::process::Command::new("xdg-open")
            .arg(&parent)
            .spawn()
            .map_err(|e| format!("xdg-open failed: {e}"))?;
    }

    Ok(())
}

/// Open the file at `path` with its default application (an `.html` file opens
/// in the default browser, a `.pdf` in the PDF reader), or the folder at `path`
/// in the system file manager:
///   macOS  → `open <path>`
///   Windows → `explorer <path>`
///   Linux   → `xdg-open <path>`
///
/// A macOS bundle (an `.app` is a directory) and a file with an exec bit are
/// refused: opening them would launch a program.
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    let canonical = validate_under_home(&path)?;
    ensure_openable(&canonical)?;

    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "linux")]
    let program = "xdg-open";

    std::process::Command::new(program)
        .arg(&canonical)
        .spawn()
        .map_err(|e| format!("{program} failed: {e}"))?;
    Ok(())
}

/// Rejects anything `open_path` must not hand to the OS launcher: bundles and
/// files with an exec bit.
fn ensure_openable(path: &Path) -> Result<(), String> {
    let meta =
        std::fs::metadata(path).map_err(|e| format!("cannot stat '{}': {e}", path.display()))?;
    if meta.is_dir() {
        if is_bundle(path) {
            return Err(format!("refusing to open bundle '{}'", path.display()));
        }
        return Ok(());
    }
    if !meta.is_file() {
        return Err(format!("'{}' is not a regular file", path.display()));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 != 0 {
            return Err(format!(
                "refusing to open executable file '{}'",
                path.display()
            ));
        }
    }
    Ok(())
}

/// Whether the launcher would run, install or edit this directory instead of showing it.
#[cfg(target_os = "macos")]
fn is_bundle(path: &Path) -> bool {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::NSString;

    let path = NSString::from_str(&path.to_string_lossy());
    NSWorkspace::sharedWorkspace().isFilePackageAtPath(&path)
}

#[cfg(not(target_os = "macos"))]
fn is_bundle(_path: &Path) -> bool {
    false
}

/// Returns the current OS: "macos", "windows", or "linux".
#[tauri::command]
pub fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

#[cfg(test)]
mod tests {
    use super::ensure_openable;

    fn scratch_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("mf-open-path-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn accepts_a_regular_file() {
        let dir = scratch_dir("regular");
        let file = dir.join("page.html");
        std::fs::write(&file, "<h1>hi</h1>").unwrap();
        assert!(ensure_openable(&file).is_ok());
    }

    #[test]
    fn accepts_a_folder() {
        let dir = scratch_dir("folder");
        let worktree = dir.join("release-1.2");
        std::fs::create_dir_all(&worktree).unwrap();
        assert_eq!(ensure_openable(&worktree), Ok(()));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn rejects_a_bundle() {
        let dir = scratch_dir("dir");
        let bundle = dir.join("Evil.app");
        std::fs::create_dir_all(&bundle).unwrap();
        let err = ensure_openable(&bundle).unwrap_err();
        assert!(err.contains("bundle"));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_an_executable_file() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch_dir("exec");
        let script = dir.join("run.command");
        std::fs::write(&script, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let err = ensure_openable(&script).unwrap_err();
        assert!(err.contains("executable"));
    }

    #[test]
    fn rejects_a_missing_path() {
        let dir = scratch_dir("missing");
        assert!(ensure_openable(&dir.join("nope.html")).is_err());
    }
}
