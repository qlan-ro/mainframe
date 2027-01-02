use super::{kinds::Kind, resolve};
use std::path::{Path, PathBuf};

/// A home folder of its own for each test, removed afterwards.
struct Home(PathBuf);

impl Home {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("mf-open-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(std::fs::canonicalize(dir).unwrap())
    }

    fn file(&self, name: &str) -> PathBuf {
        let path = self.0.join(name);
        std::fs::write(&path, "text").unwrap();
        path
    }

    fn folder(&self, name: &str) -> PathBuf {
        let path = self.0.join(name);
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn kind(&self, path: &Path) -> Result<Kind, String> {
        resolve(path.to_str().unwrap(), &self.0).map(|target| target.kind)
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn documents_source_files_and_folders_open() {
    let home = Home::new("known");
    for (name, kind) in [
        ("spec.pdf", Kind::Document),
        ("SCAN.PDF", Kind::Document),
        ("page.html", Kind::Document),
        ("photo.jpeg", Kind::Document),
        ("demo.mp4", Kind::Document),
        ("budget.xlsx", Kind::Document),
        ("README.md", Kind::Document),
        ("v1.2 final.docx", Kind::Document),
        ("main.rs", Kind::Text),
        ("run.py", Kind::Text),
        ("deploy.sh", Kind::Text),
        ("package.json", Kind::Text),
        ("App.csproj", Kind::Text),
        (".env.example", Kind::Text),
        (".gitignore", Kind::Text),
        ("Makefile", Kind::Text),
    ] {
        assert_eq!(home.kind(&home.file(name)), Ok(kind), "{name}");
    }
    for name in ["src", "release-1.2"] {
        assert_eq!(home.kind(&home.folder(name)), Ok(Kind::Folder), "{name}");
    }
}

#[test]
fn a_file_of_an_unknown_type_is_refused_with_its_type() {
    let home = Home::new("unknown");
    for (name, reason) in [
        ("setup.terminal", ".terminal"),
        ("setup.TERMINAL", ".terminal"),
        ("spec.pdf.terminal", ".terminal"),
        ("run.command", ".command"),
        ("run.tool", ".tool"),
        ("site.webloc", ".webloc"),
        ("share.inetloc", ".inetloc"),
        ("file.fileloc", ".fileloc"),
        ("job.workflow", ".workflow"),
        ("job.scpt", ".scpt"),
        ("job.applescript", ".applescript"),
        ("app.jar", ".jar"),
        ("app.pkg", ".pkg"),
        ("app.dmg", ".dmg"),
        ("app.desktop", ".desktop"),
        ("app.exe", ".exe"),
        ("work.mobileconfig", ".mobileconfig"),
        ("pane.prefPane", ".prefpane"),
        ("macro.docm", ".docm"),
        ("spec.pdf ", ".pdf "),
        ("spec", "no file extension"),
        ("spec.", "no file extension"),
        (".pdf", "no file extension"),
    ] {
        let error = home.kind(&home.file(name)).expect_err(name);
        assert!(error.contains(reason), "{name}: {error}");
    }
}

#[cfg(unix)]
#[test]
fn a_link_opens_only_a_file_of_the_type_it_shows() {
    let home = Home::new("links");
    for (link, real, opens) in [
        ("spec.pdf", "setup.terminal", false),
        ("notes.pdf", "notes.html", false),
        ("latest", "report.pdf", false),
        ("bare.pdf", "bare", false),
        ("CLAUDE.md", "AGENTS.md", true),
        ("cover.PNG", "cover-2.png", true),
    ] {
        let real = home.file(real);
        let link = home.0.join(link);
        std::os::unix::fs::symlink(&real, &link).unwrap();
        // A second link in between must not hide the real file.
        let outer = home.folder("outer").join(link.file_name().unwrap());
        std::os::unix::fs::symlink(&link, &outer).unwrap();
        for clicked in [&link, &outer] {
            let target = resolve(clicked.to_str().unwrap(), &home.0);
            match target {
                Ok(target) => assert!(opens && target.path == real, "{}", clicked.display()),
                Err(error) => {
                    let named = real.file_name().unwrap().to_str().unwrap();
                    assert!(!opens && error.contains(named), "{error}");
                }
            }
        }
    }
}

#[cfg(unix)]
#[test]
fn a_program_is_refused_whatever_its_name() {
    use std::os::unix::fs::PermissionsExt;
    let home = Home::new("program");
    let file = home.file("spec.pdf");
    for mode in [0o755, 0o645] {
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(mode)).unwrap();
        let error = home.kind(&file).unwrap_err();
        assert!(error.contains("program"), "{error}");
    }
}

#[test]
fn a_file_that_is_gone_or_outside_the_home_folder_is_refused() {
    let home = Home::new("inside");
    let other = Home::new("outside");
    for (path, reason) in [
        (home.0.join("gone.pdf"), "gone.pdf"),
        (other.file("spec.pdf"), "home folder"),
    ] {
        let error = home.kind(&path).unwrap_err();
        assert!(error.contains(reason), "{error}");
    }
}

#[cfg(unix)]
#[test]
fn a_launcher_that_fails_says_so_and_one_that_stays_does_not_hold_the_app() {
    use super::elsewhere::{run, Launcher};
    let shell = |script: &str| {
        let arguments = ["-c", script].map(Into::into).to_vec();
        let program = "sh";
        run(
            Launcher { program, arguments },
            std::time::Duration::from_secs(1),
        )
    };
    assert_eq!(shell("exit 0"), Ok(()));
    assert_eq!(shell("sleep 3"), Ok(()));
    let error = shell("exit 4").unwrap_err();
    assert!(error.contains("No app"), "{error}");
}

#[test]
fn outside_macos_a_source_file_goes_to_a_text_editor_only() {
    use super::elsewhere::{launcher, System};
    let editor = || Some("editor.desktop".to_owned());
    for (system, kind, editor, expected) in [
        (
            System::Linux,
            Kind::Document,
            editor(),
            Some("xdg-open /h/f"),
        ),
        (System::Linux, Kind::Folder, None, Some("xdg-open /h/f")),
        (
            System::Linux,
            Kind::Text,
            editor(),
            Some("gtk-launch editor.desktop /h/f"),
        ),
        (System::Linux, Kind::Text, None, None),
        (System::Windows, Kind::Document, None, Some("explorer /h/f")),
        (System::Windows, Kind::Text, None, Some("notepad /h/f")),
    ] {
        let path = "/h/f".into();
        let command = launcher(system, &super::Target { path, kind }, || editor).map(|found| {
            let words = found.arguments.iter().map(|word| word.to_str().unwrap());
            [found.program]
                .into_iter()
                .chain(words)
                .collect::<Vec<_>>()
                .join(" ")
        });
        assert_eq!(command.ok().as_deref(), expected, "{system:?} {kind:?}");
    }
}

#[cfg(target_os = "macos")]
mod on_a_mac {
    use super::{super::macos, resolve, Home, Kind};
    use std::ffi::CString;
    use std::path::Path;

    fn set_attribute(path: &Path, name: &str, value: &[u8]) {
        let path = CString::new(path.to_str().unwrap()).unwrap();
        let name = CString::new(name).unwrap();
        // SAFETY: both strings end in NUL and the length is the slice's own.
        let result = unsafe {
            libc::setxattr(
                path.as_ptr(),
                name.as_ptr(),
                value.as_ptr().cast(),
                value.len(),
                0,
                0,
            )
        };
        assert_eq!(result, 0, "{}", std::io::Error::last_os_error());
    }

    fn finder_flags(flags: u8) -> [u8; 32] {
        let mut info = [0; 32];
        info[8] = flags;
        info
    }

    #[test]
    fn a_package_is_not_a_folder() {
        let home = Home::new("package");
        let flagged = home.folder("plain name");
        set_attribute(&flagged, "com.apple.FinderInfo", &finder_flags(0x20));
        let named = ["Tool.app", "job.workflow", "pane.prefPane"].map(|name| home.folder(name));
        for package in named.iter().chain([&flagged]) {
            let error = home.kind(package).unwrap_err();
            assert!(error.contains("not a plain folder"), "{error}");
        }
    }

    #[test]
    fn a_finder_alias_is_refused() {
        let home = Home::new("alias");
        let alias = home.file("spec.pdf");
        assert_eq!(home.kind(&alias), Ok(Kind::Document));
        set_attribute(&alias, "com.apple.FinderInfo", &finder_flags(0x80));
        let error = home.kind(&alias).unwrap_err();
        assert!(error.contains("alias"), "{error}");
    }

    #[test]
    fn the_type_picks_the_app_not_a_setting_stored_on_the_file() {
        let home = Home::new("open-with");
        let file = home.file("spec.pdf");
        let app_for = |path: &Path| {
            macos::application(&resolve(path.to_str().unwrap(), &home.0).unwrap()).unwrap()
        };
        let usual = app_for(&file);
        let setting = br#"<?xml version="1.0"?><plist version="1.0"><dict><key>bundleidentifier</key><string>com.apple.Terminal</string><key>path</key><string>/System/Applications/Utilities/Terminal.app</string><key>version</key><integer>0</integer></dict></plist>"#;
        set_attribute(&file, "com.apple.LaunchServices.OpenWith", setting);
        assert_eq!(app_for(&file), usual);
        assert!(!usual.ends_with("Terminal.app"), "{}", usual.display());
    }

    #[test]
    fn a_text_file_never_gets_the_app_that_runs_it() {
        let path = "/h/run.command".into();
        let kind = Kind::Text;
        let app = macos::application(&super::super::Target { path, kind }).unwrap();
        assert!(!app.ends_with("Terminal.app"), "{}", app.display());
    }

    #[test]
    fn every_kind_finds_an_app() {
        let home = Home::new("apps");
        for path in [
            home.folder("src"),
            home.file("run.py"),
            home.file("rows.jsonl"),
        ] {
            let target = resolve(path.to_str().unwrap(), &home.0).unwrap();
            let app = macos::application(&target).unwrap();
            assert!(app.is_dir(), "{} for {}", app.display(), path.display());
        }
    }
}
