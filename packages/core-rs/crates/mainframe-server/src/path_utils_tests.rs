use super::*;
use std::fs;
use tempfile::tempdir;

#[tokio::test]
async fn codex_instructions_are_readable_without_exposing_other_config_files() {
    let tmp = tempdir().unwrap();
    let config = fs::canonicalize(tmp.path()).unwrap().join(".codex");
    fs::create_dir(&config).unwrap();
    let instructions = config.join("AGENTS.md");
    let auth = config.join("auth.json");
    fs::write(&instructions, "instructions").unwrap();
    fs::write(&auth, "private").unwrap();
    let resolve = async |path: &Path| {
        let (base, path) = (tmp.path().to_str().unwrap(), path.to_str().unwrap());
        resolve_codex_instruction_path(base, path, &config).await
    };

    assert_eq!(
        resolve(&instructions).await.as_deref(),
        instructions.to_str()
    );
    assert_eq!(resolve(&auth).await, None);
    #[cfg(unix)]
    {
        fs::remove_file(&instructions).unwrap();
        std::os::unix::fs::symlink(&auth, &instructions).unwrap();
        assert_eq!(resolve(&instructions).await, None, "a link to a secret");
    }
}

/// Traversal, absolute, sibling-prefix and symlink escapes are covered where
/// the rule lives, in `mainframe-runtime/src/fs_tests.rs`.
#[tokio::test]
async fn a_path_resolves_to_its_real_location_anywhere_inside_the_base() {
    let tmp = tempdir().unwrap();
    let base = fs::canonicalize(tmp.path()).unwrap();
    fs::create_dir(base.join("src")).unwrap();
    let inside_root = base.strip_prefix("/").unwrap().to_str().unwrap();
    let base = base.to_str().unwrap();
    let src = format!("{base}/src");
    for (base, requested, expected) in [
        (base, "src", Some(src.as_str())),
        (base, ".", Some(base)),
        ("/", inside_root, Some(base)),
        ("/nonexistent-base-path-12345", "file.txt", None),
    ] {
        let resolved = resolve_readable_path(base, requested).await;
        assert_eq!(
            resolved,
            expected.map(|path| (path.to_owned(), true)),
            "{requested} in {base}"
        );
    }
}
