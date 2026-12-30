use std::process::Command;

pub(crate) fn ran_in_git_fixture(module: &str, name: &str) -> bool {
    const MARKER: &str = "MAINFRAME_ISOLATED_GIT_TEST";
    let test = match module.split_once("::") {
        Some((_, module)) => format!("{module}::{name}"),
        None => name.to_owned(),
    };
    if std::env::var(MARKER).as_deref() == Ok(test.as_str()) {
        return false;
    }

    let home = tempfile::tempdir().unwrap();
    let mut child = Command::new(std::env::current_exe().unwrap());
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("GIT_") {
            child.env_remove(key);
        }
    }
    // The route and fixture both spawn Git, so isolate their environment together.
    let output = child
        .args(["--exact", &test])
        .env(MARKER, &test)
        .env("HOME", home.path())
        .env_remove("CLAUDE_CONFIG_DIR")
        .env("XDG_CONFIG_HOME", home.path())
        .env("GIT_CONFIG_GLOBAL", home.path().join(".gitconfig"))
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains("test result: ok. 1 passed;"),
        "{test} failed: {stdout}{}",
        String::from_utf8_lossy(&output.stderr)
    );
    true
}
