/// Puts a text on the clipboard as a file, to be pasted into a mail, a chat or a folder.
#[tauri::command]
pub async fn copy_file(name: String, content: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let folder = std::env::temp_dir().join("mainframe-copied-file");
        let clipboard = objc2_app_kit::NSPasteboard::generalPasteboard();
        macos::copy(&folder, &clipboard, &name, &content)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (name, content);
        Err("Copying a file works on a Mac only".to_owned())
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::super::download::write_new;
    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::NSPasteboard;
    use objc2_foundation::{NSArray, NSString, NSURL};
    use std::path::Path;

    /// `folder` holds only the file on the clipboard, so the one before it goes.
    pub(super) fn copy(
        folder: &Path,
        clipboard: &NSPasteboard,
        name: &str,
        content: &str,
    ) -> Result<(), String> {
        let failed = |why: String| format!("Copying {name} failed: {why}");
        if let Err(e) = std::fs::remove_dir_all(folder) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(failed(e.to_string()));
            }
        }
        let path = write_new(folder, name, content).map_err(|e| failed(e.to_string()))?;
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        clipboard.clearContents();
        if !clipboard.writeObjects(&NSArray::from_retained_slice(&[
            ProtocolObject::from_retained(url),
        ])) {
            return Err(failed("the clipboard refused it".to_owned()));
        }
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::copy;
        use objc2_app_kit::{NSPasteboard, NSPasteboardTypeFileURL};
        use objc2_foundation::NSURL;

        #[test]
        fn the_clipboard_holds_the_last_copied_file() {
            let folder = std::env::temp_dir().join(format!("mf-copy-file-{}", std::process::id()));
            let clipboard = NSPasteboard::pasteboardWithUniqueName();
            let on_clipboard = || {
                let url = clipboard.stringForType(unsafe { NSPasteboardTypeFileURL });
                let path = NSURL::URLWithString(&url.unwrap()).unwrap().path().unwrap();
                std::path::PathBuf::from(path.to_string())
            };

            copy(&folder, &clipboard, "Load test, 500 users.html", "<p>1</p>").unwrap();
            let first = on_clipboard();
            assert_eq!(first.file_name().unwrap(), "Load test, 500 users.html");
            copy(&folder, &clipboard, "Zürich 100%.html", "<p>2</p>").unwrap();
            assert_eq!(std::fs::read_to_string(on_clipboard()).unwrap(), "<p>2</p>");
            assert!(!first.exists());

            assert!(copy(&folder, &clipboard, "../out.html", "x").is_err());
            let _ = std::fs::remove_dir_all(&folder);
        }
    }
}
