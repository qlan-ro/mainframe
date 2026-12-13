use std::collections::HashMap;
use std::sync::Mutex;

use super::*;
use mainframe_types::settings_kv::{MemorySettings, SettingsError, SettingsResult};

struct FnRunner<F> {
    f: F,
    calls: Mutex<Vec<(String, Vec<String>)>>,
}
impl<F> FnRunner<F> {
    fn new(f: F) -> Self {
        Self {
            f,
            calls: Mutex::new(Vec::new()),
        }
    }
    fn called_with(&self, cmd: &str, args: &[&str]) -> bool {
        let want: Vec<String> = args.iter().map(|a| a.to_string()).collect();
        self.calls
            .lock()
            .unwrap()
            .iter()
            .any(|(c, a)| c == cmd && a == &want)
    }
}
impl<F: Fn(&str, &[String]) -> RunResult + Send + Sync> Runner for FnRunner<F> {
    fn run(&self, cmd: String, args: Vec<String>, _timeout: Duration) -> BoxFuture<'_, RunResult> {
        self.calls.lock().unwrap().push((cmd.clone(), args.clone()));
        let r = (self.f)(&cmd, &args);
        Box::pin(async move { r })
    }
}

fn ok(stdout: &str) -> RunResult {
    RunResult {
        ok: true,
        stdout: stdout.to_string(),
    }
}
fn fail() -> RunResult {
    RunResult {
        ok: false,
        stdout: String::new(),
    }
}
fn has_version(args: &[String]) -> bool {
    args.iter().any(|a| a == "--version")
}

/// A `PATH` of one directory holding an executable `name` (or nothing).
fn path_with(name: Option<&str>) -> (tempfile::TempDir, ResolvedPath) {
    let dir = tempfile::tempdir().unwrap();
    if let Some(name) = name {
        use std::os::unix::fs::PermissionsExt;
        let file = dir.path().join(name);
        std::fs::write(&file, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let path = ResolvedPath::from_value(dir.path().to_string_lossy().into_owned());
    (dir, path)
}

#[tokio::test]
async fn uses_a_configured_path_and_validates_via_version() {
    let runner = FnRunner::new(|_cmd: &str, args: &[String]| {
        if has_version(args) {
            ok("claude 1.2.3\n")
        } else {
            fail()
        }
    });
    let s = MemorySettings::default().with(
        "provider",
        "claude.executablePath",
        "/usr/local/bin/claude",
    );
    let (_dir, path) = path_with(Some("claude"));
    let deps = ResolverDeps {
        settings: &s,
        run: &runner,
        path: &path,
    };
    let r = resolve_adapter_executable("claude", &deps).await;
    assert_eq!(
        r,
        ResolvedExecutable {
            path: "/usr/local/bin/claude".into(),
            source: ExecutableSource::Config,
            valid: true,
            version: Some("1.2.3".into()),
        }
    );
    assert!(runner.called_with("/usr/local/bin/claude", &["--version"]));
}

#[tokio::test]
async fn detects_the_bare_name_on_the_resolved_path_and_reports_detected() {
    let runner = FnRunner::new(|_cmd: &str, args: &[String]| {
        if has_version(args) {
            ok("claude 9.9.9\n")
        } else {
            fail()
        }
    });
    let s = MemorySettings::default();
    let (dir, path) = path_with(Some("claude"));
    let deps = ResolverDeps {
        settings: &s,
        run: &runner,
        path: &path,
    };
    let r = resolve_adapter_executable("claude", &deps).await;
    let expected = dir.path().join("claude").to_string_lossy().into_owned();
    assert_eq!(
        r,
        ResolvedExecutable {
            path: expected.clone(),
            source: ExecutableSource::Detected,
            valid: true,
            version: Some("9.9.9".into()),
        }
    );
    assert!(runner.called_with(&expected, &["--version"]));
}

#[tokio::test]
async fn ignores_a_non_executable_file_of_the_same_name() {
    let runner = FnRunner::new(|_cmd: &str, _args: &[String]| ok("codex 1.0.0"));
    let s = MemorySettings::default();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("codex"), "not executable").unwrap();
    let path = ResolvedPath::from_value(dir.path().to_string_lossy().into_owned());
    let deps = ResolverDeps {
        settings: &s,
        run: &runner,
        path: &path,
    };
    let r = resolve_adapter_executable("codex", &deps).await;
    assert_eq!(r.source, ExecutableSource::Fallback);
    assert_eq!(r.path, "codex");
}

#[tokio::test]
async fn falls_back_to_bare_name_when_nothing_is_found() {
    let runner = FnRunner::new(|_cmd: &str, _args: &[String]| fail());
    let s = MemorySettings::default();
    let (_dir, path) = path_with(None);
    let deps = ResolverDeps {
        settings: &s,
        run: &runner,
        path: &path,
    };
    let r = resolve_adapter_executable("claude", &deps).await;
    assert_eq!(
        r,
        ResolvedExecutable {
            path: "claude".into(),
            source: ExecutableSource::Fallback,
            valid: false,
            version: None,
        }
    );
}

/// A store whose reads fail, for the unreadable-setting path.
struct UnreadableSettings;
impl SettingsKv for UnreadableSettings {
    fn get<'a>(&'a self, _: &'a str, _: &'a str) -> BoxFuture<'a, SettingsResult<Option<String>>> {
        Box::pin(async { Err(SettingsError::Store("database is locked".into())) })
    }
    fn get_by_category<'a>(
        &'a self,
        _: &'a str,
    ) -> BoxFuture<'a, SettingsResult<HashMap<String, String>>> {
        Box::pin(async { Err(SettingsError::Store("database is locked".into())) })
    }
    fn set<'a>(&'a self, _: &'a str, _: &'a str, _: &'a str) -> BoxFuture<'a, SettingsResult<()>> {
        Box::pin(async { Err(SettingsError::Store("database is locked".into())) })
    }
    fn delete<'a>(&'a self, _: &'a str, _: &'a str) -> BoxFuture<'a, SettingsResult<()>> {
        Box::pin(async { Err(SettingsError::Store("database is locked".into())) })
    }
}

#[tokio::test]
async fn an_unreadable_configured_path_falls_through_to_detection() {
    let runner = FnRunner::new(|_cmd: &str, args: &[String]| {
        if has_version(args) {
            ok("claude 2.0.0\n")
        } else {
            fail()
        }
    });
    let (dir, path) = path_with(Some("claude"));
    let deps = ResolverDeps {
        settings: &UnreadableSettings,
        run: &runner,
        path: &path,
    };
    let r = resolve_adapter_executable("claude", &deps).await;
    assert_eq!(r.source, ExecutableSource::Detected);
    assert_eq!(r.path, dir.path().join("claude").to_string_lossy());
}

#[tokio::test]
async fn default_run_returns_ok_false_for_a_nonexistent_binary() {
    let r = default_run(
        "definitely-not-a-real-binary-xyz",
        &["--version".to_string()],
        Duration::from_secs(2),
        None,
    )
    .await;
    assert!(!r.ok);
}

fn gemini_app(root: &std::path::Path) -> String {
    use std::os::unix::fs::PermissionsExt;
    let exe = root.join("Gemini.app/Contents/Helpers/agy");
    std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
    std::fs::write(&exe, "#!/bin/sh\n").unwrap();
    std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
    exe.display().to_string()
}

#[tokio::test]
async fn a_working_path_wins_but_a_missing_or_broken_agy_uses_gemini() {
    let apps = tempfile::tempdir().unwrap();
    let helper = gemini_app(apps.path());
    let roots = [apps.path().to_owned()];
    for (name, works) in [(Some("agy"), true), (Some("agy"), false), (None, false)] {
        let (dir, path) = path_with(name);
        let runner = FnRunner::new(|cmd: &str, args: &[String]| {
            if cmd == "/usr/bin/codesign" && args.last() == Some(&helper) {
                ok("")
            } else if has_version(args) && (cmd == helper || works) {
                ok("1.5.5")
            } else {
                fail()
            }
        });
        let result = detect("agy", &path, &runner, &roots).await;
        let expected = if works {
            dir.path().join("agy").display().to_string()
        } else {
            helper.clone()
        };
        assert_eq!(result.path, expected);
        assert!(result.valid);
        assert_eq!(result.source, ExecutableSource::Detected);
        assert_eq!(result.version.as_deref(), Some("1.5.5"));
        assert_eq!(runner.called_with(&helper, &["--version"]), !works);
    }
}

#[tokio::test]
async fn skips_unsigned_or_broken_helpers_and_tries_the_next_applications_folder() {
    let (_dir, path) = path_with(None);
    let apps = tempfile::tempdir().unwrap();
    let roots = ["system", "user"].map(|name| apps.path().join(name));
    let first = gemini_app(&roots[0]);
    let second = gemini_app(&roots[1]);
    for signed in [true, false] {
        let runner = FnRunner::new(|cmd: &str, args: &[String]| {
            if cmd == "/usr/bin/codesign" && (signed || args.last() == Some(&second)) {
                ok("")
            } else if cmd == second && has_version(args) {
                ok("1.5.5")
            } else {
                fail()
            }
        });
        assert!(!detect("agy", &path, &runner, &roots[..1]).await.valid);
        assert_eq!(detect("agy", &path, &runner, &roots).await.path, second);
        assert_eq!(runner.called_with(&first, &["--version"]), signed);
    }
}

#[tokio::test]
async fn a_broken_configured_agy_stays_visible_even_with_a_working_alternative() {
    let (_dir, path) = path_with(Some("agy"));
    let runner = FnRunner::new(|cmd: &str, _: &[String]| {
        if cmd == "/missing/agy" {
            fail()
        } else {
            ok("1.5.5")
        }
    });
    let deps = ResolverDeps {
        settings: &MemorySettings::default().with("provider", "agy.executablePath", "/missing/agy"),
        run: &runner,
        path: &path,
    };
    let result = resolve_adapter_executable("agy", &deps).await;
    assert!(!result.valid);
    assert_eq!(result.path, "/missing/agy");
    assert_eq!(result.source, ExecutableSource::Config);
}
