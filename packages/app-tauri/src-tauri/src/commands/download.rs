use std::io::Write;
use std::path::{Path, PathBuf};

/// Saves an exported text under `name` in the Downloads folder. The webview
/// itself drops every download.
#[tauri::command]
pub async fn save_download(name: String, content: String) -> Result<(), String> {
    let folder = dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Downloads")))
        .ok_or("Mainframe can't find your Downloads folder.")?;
    save_new(&folder, &name, &content)
}

fn save_new(folder: &Path, name: &str, content: &str) -> Result<(), String> {
    write_new(folder, name, content)
        .map(drop)
        .map_err(|e| format!("Saving {name} to your Downloads folder failed: {e}"))
}

/// Never replaces a file, and never writes outside `folder`.
pub(super) fn write_new(folder: &Path, name: &str, content: &str) -> std::io::Result<PathBuf> {
    if Path::new(name).file_name() != Some(name.as_ref()) {
        let message = format!("'{name}' is not a file name");
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            message,
        ));
    }
    std::fs::create_dir_all(folder)?;
    let path = folder.join(name);
    std::fs::File::create_new(&path)?.write_all(content.as_bytes())?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::save_new;

    #[test]
    fn an_export_is_saved_as_a_new_file_of_the_folder_only() {
        let base = std::env::temp_dir().join(format!("mf-save-download-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let folder = base.join("Downloads");

        assert_eq!(save_new(&folder, "chat-1.md", "# Plan\n\nDone ✓"), Ok(()));
        let saved = || std::fs::read_to_string(folder.join("chat-1.md")).unwrap();
        assert_eq!(saved(), "# Plan\n\nDone ✓");

        for refused in ["chat-1.md", "../out.md", "sub/out.md", "..", ""] {
            assert!(save_new(&folder, refused, "other").is_err(), "{refused}");
        }
        assert_eq!(saved(), "# Plan\n\nDone ✓");
        assert!(!base.join("out.md").exists());
        let _ = std::fs::remove_dir_all(&base);
    }
}
