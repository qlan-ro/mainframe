use super::*;

#[tokio::test]
async fn confinement_rejects_traversal_absolute_and_symlink_escapes() {
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path().join("a");
    let sibling = tmp.path().join("ab");
    std::fs::create_dir(&base).unwrap();
    std::fs::create_dir(&sibling).unwrap();
    std::fs::write(base.join("inside"), "inside").unwrap();
    std::fs::write(sibling.join("outside"), "outside").unwrap();
    let base_str = base.to_str().unwrap();
    assert_eq!(
        resolve_and_validate_path(base_str, "../ab/outside").await,
        None
    );
    assert_eq!(
        resolve_and_validate_path(base_str, sibling.to_str().unwrap()).await,
        None
    );
    assert_eq!(resolve_and_validate_path(base_str, "missing").await, None);
    let expected = std::fs::canonicalize(&base).unwrap().join("inside");
    assert_eq!(
        resolve_and_validate_path(base_str, "inside").await,
        Some(expected.to_string_lossy().into_owned())
    );
    std::os::unix::fs::symlink(&sibling, base.join("escape")).unwrap();
    assert_eq!(
        resolve_and_validate_path(base_str, "escape/outside").await,
        None
    );
}

#[tokio::test]
async fn concurrent_replacements_are_complete_and_leave_no_temporary_files() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("data");
    let (a, b) = tokio::join!(
        write_atomic(&path, b"first", false),
        write_atomic(&path, b"second", false)
    );
    a.unwrap();
    b.unwrap();
    let contents = std::fs::read_to_string(&path).unwrap();
    assert!(contents == "first" || contents == "second");
    assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 1);
}

#[tokio::test]
async fn failed_rename_cleans_temporary_file() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("directory");
    std::fs::create_dir(&path).unwrap();
    let error = write_atomic(&path, b"data", false).await.unwrap_err();
    assert_eq!(error.stage, AtomicWriteStage::Rename);
    assert_eq!(error.path, path);
    assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 1);
    std::fs::remove_dir(&path).unwrap();
    write_atomic(&path, b"recovered", false).await.unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"recovered");
}

#[tokio::test]
async fn credentials_are_owner_only_on_creation_and_replacement() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("credentials");
    for contents in [b"first".as_slice(), b"second".as_slice()] {
        write_atomic(&path, contents, true).await.unwrap();
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
    assert_eq!(std::fs::read(&path).unwrap(), b"second");
}

#[tokio::test]
async fn replacing_a_file_keeps_its_permissions() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("private.json");
    std::fs::write(&path, "{}").unwrap();
    std::fs::set_permissions(&path, Permissions::from_mode(0o640)).unwrap();
    write_atomic(&path, b"[]", false).await.unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"[]");
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o640
    );
}

#[tokio::test]
async fn a_save_replaces_a_file_whole_and_respects_its_permissions() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("notes.txt");
    let set_mode = |path: &Path, mode| {
        std::fs::set_permissions(path, Permissions::from_mode(mode)).unwrap();
    };
    std::fs::write(&path, "old text").unwrap();
    let mut previous = std::fs::File::open(&path).unwrap();
    save_file(&path, b"new").await.unwrap();
    let mut kept = String::new();
    previous.read_to_string(&mut kept).unwrap();
    assert_eq!(kept, "old text", "the old contents were never cut short");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "new");
    assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 1);

    let long_name = tmp.path().join("n".repeat(250));
    save_file(&long_name, b"long").await.unwrap();
    assert_eq!(std::fs::read_to_string(&long_name).unwrap(), "long");

    set_mode(tmp.path(), 0o555);
    let closed_folder = save_file(&path, b"in place").await;
    set_mode(tmp.path(), 0o755);
    closed_folder.unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "in place");

    set_mode(&path, 0o444);
    // Privileged test runners can write even read-only files.
    if std::fs::OpenOptions::new().write(true).open(&path).is_ok() {
        return;
    }
    let refused = save_file(&path, b"forced").await.unwrap_err();
    assert_eq!(refused.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "in place");
}

#[test]
fn private_dirs_are_created_owner_only_with_their_parents() {
    let tmp = tempfile::tempdir().unwrap();
    let nested = tmp.path().join("data").join("logs");
    create_private_dir_all(&nested).unwrap();
    let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(&nested), 0o700);
    assert_eq!(mode(&tmp.path().join("data")), 0o700);
}

#[test]
fn restricting_clears_shared_bits_through_symlinks_and_skips_missing_paths() {
    let tmp = tempfile::tempdir().unwrap();
    let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
    let (dir, file) = (tmp.path().join("dir"), tmp.path().join("file"));
    std::fs::create_dir(&dir).unwrap();
    std::fs::write(&file, "x").unwrap();
    std::fs::set_permissions(&dir, Permissions::from_mode(0o755)).unwrap();
    std::fs::set_permissions(&file, Permissions::from_mode(0o644)).unwrap();
    let link = tmp.path().join("link");
    std::os::unix::fs::symlink(&file, &link).unwrap();
    for path in [&dir, &link, &tmp.path().join("missing")] {
        restrict_to_owner(path).unwrap();
    }
    assert_eq!((mode(&dir), mode(&file)), (0o700, 0o600));
}
