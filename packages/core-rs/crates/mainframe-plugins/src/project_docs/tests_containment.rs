//! Containment against the filesystem: symlinked roots, symlinks inside the
//! root, directories replaced mid-operation, and project ids that differ only
//! in case.
#![cfg(unix)]

use std::ffi::OsStr;
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::symlink;
use std::path::Path;
use std::sync::Arc;

use super::local::{Anchor, Probe};
use super::{
    DocumentError, DocumentPath, LocalDocumentStore, ProjectDocumentStore, ProjectDocuments,
    Revision, WriteCondition, dir_name,
};

/// A file name that is not UTF-8, which Linux volumes accept.
const NON_UTF8: &[u8] = b"do\xffcs";

fn doc(path: &str) -> DocumentPath {
    DocumentPath::parse(path).unwrap()
}

/// `outside/secret.md` holding "secret", the file no store may reach.
fn outside(dir: &Path) -> std::path::PathBuf {
    let outside = dir.join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret.md"), "secret").unwrap();
    outside
}

/// Every operation on `store` is refused as a symlink, and `outside` keeps
/// exactly its one untouched file.
async fn assert_sealed(store: &dyn ProjectDocumentStore, outside: &Path) {
    let read = store.read(&doc("secret.md")).await;
    assert!(matches!(read, Err(DocumentError::Symlink(_))), "{read:?}");
    let list = store.list().await;
    assert!(matches!(list, Err(DocumentError::Symlink(_))), "{list:?}");
    for condition in [
        WriteCondition::Absent,
        WriteCondition::Matches(Revision::of(b"secret")),
    ] {
        for path in ["secret.md", "new.md"] {
            let write = store.write(&doc(path), "pwned", &condition).await;
            assert!(
                matches!(
                    write,
                    Err(DocumentError::Symlink(_) | DocumentError::ReadOnly)
                ),
                "{write:?}"
            );
        }
    }
    assert_eq!(
        std::fs::read_to_string(outside.join("secret.md")).unwrap(),
        "secret"
    );
    assert_eq!(std::fs::read_dir(outside).unwrap().count(), 1);
}

#[tokio::test]
async fn symlinks_inside_the_root_are_never_followed() {
    let dir = tempfile::tempdir().unwrap();
    let outside = outside(dir.path());
    let root = dir.path().join("docs");
    std::fs::create_dir_all(&root).unwrap();
    symlink(outside.join("secret.md"), root.join("link.md")).unwrap();
    symlink(&outside, root.join("linked")).unwrap();
    let store = LocalDocumentStore::writable(&root);

    for path in [doc("link.md"), doc("linked/secret.md")] {
        let read = store.read(&path).await;
        assert!(matches!(read, Err(DocumentError::Symlink(_))), "{read:?}");
        let current = Revision::of(b"secret");
        for condition in [WriteCondition::Absent, WriteCondition::Matches(current)] {
            let write = store.write(&path, "pwned", &condition).await;
            assert!(matches!(write, Err(DocumentError::Symlink(_))), "{write:?}");
        }
    }
    let created = store
        .write(&doc("linked/new.md"), "x", &WriteCondition::Absent)
        .await;
    assert!(matches!(created, Err(DocumentError::Symlink(_))));
    assert!(store.list().await.unwrap().is_empty());
    assert_eq!(
        std::fs::read_to_string(outside.join("secret.md")).unwrap(),
        "secret"
    );
    assert!(!outside.join("new.md").exists());
}

#[tokio::test]
async fn a_symlinked_document_root_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let outside = outside(dir.path());
    let root = dir.path().join("docs");
    symlink(&outside, &root).unwrap();

    assert_sealed(&LocalDocumentStore::writable(&root), &outside).await;
    assert_sealed(&LocalDocumentStore::read_only(&root), &outside).await;
}

#[test]
fn a_root_name_that_is_not_utf8_is_still_checked() {
    let name = OsStr::from_bytes(NON_UTF8);
    let anchor = Anchor::of_root(&Path::new("/data").join(name));
    assert_eq!(anchor.base, Path::new("/data"));
    assert_eq!(anchor.below, [name]);

    let relative = Anchor::of_root(Path::new("docs"));
    assert_eq!(relative.base, Path::new("."));
    assert_eq!(relative.below, [OsStr::new("docs")]);
}

#[tokio::test]
async fn a_symlinked_root_whose_name_is_not_utf8_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let outside = outside(dir.path());
    let root = dir.path().join(OsStr::from_bytes(NON_UTF8));
    // APFS refuses such names, so only volumes that accept them can test this.
    if let Err(err) = symlink(&outside, &root) {
        eprintln!("skipped: the volume refuses names that are not UTF-8 ({err})");
        return;
    }
    assert_sealed(&LocalDocumentStore::writable(&root), &outside).await;
    assert_sealed(&LocalDocumentStore::read_only(&root), &outside).await;
}

#[tokio::test]
async fn a_symlinked_project_directory_cannot_reach_another_project() {
    let dir = tempfile::tempdir().unwrap();
    let projects = dir.path().join("projects");
    let documents = ProjectDocuments::new(projects.clone());
    let victim = projects.join(dir_name("victim")).join("docs");
    std::fs::create_dir_all(&victim).unwrap();
    std::fs::write(victim.join("secret.md"), "secret").unwrap();

    // The attacker's project directory is a link to the victim's.
    symlink(
        projects.join(dir_name("victim")),
        projects.join(dir_name("attacker")),
    )
    .unwrap();
    assert_sealed(documents.store("attacker").unwrap().as_ref(), &victim).await;

    // So is a project whose `docs` alone is a link.
    let linked = projects.join(dir_name("linked"));
    std::fs::create_dir_all(&linked).unwrap();
    symlink(&victim, linked.join("docs")).unwrap();
    assert_sealed(documents.store("linked").unwrap().as_ref(), &victim).await;
}

/// A probe that, the first time the walk reaches `at`, swaps `<root>/plans`
/// for a symlink to `outside` (the real directory moves to `plans-moved`).
fn swap_plans_at(at: &'static str, root: &Path, outside: &Path) -> Probe {
    let (root, outside) = (root.to_path_buf(), outside.to_path_buf());
    let swapped = std::sync::atomic::AtomicBool::new(false);
    Probe::new(move |reached| {
        if reached == at && !swapped.swap(true, std::sync::atomic::Ordering::SeqCst) {
            std::fs::rename(root.join("plans"), root.join("plans-moved")).unwrap();
            symlink(&outside, root.join("plans")).unwrap();
        }
    })
}

#[tokio::test]
async fn a_directory_replaced_mid_operation_cannot_redirect_it() {
    let dir = tempfile::tempdir().unwrap();
    let outside = outside(dir.path());
    let root = dir.path().join("docs");
    let fresh = |at: &'static str| {
        let _ = std::fs::remove_file(root.join("plans"));
        let _ = std::fs::remove_dir_all(root.join("plans-moved"));
        std::fs::create_dir_all(root.join("plans")).unwrap();
        std::fs::write(root.join("plans/secret.md"), "inside").unwrap();
        LocalDocumentStore::writable(&root).with_probe(swap_plans_at(at, &root, &outside))
    };
    let inside = Revision::of(b"inside");

    // A read already inside `plans` keeps reading the directory it walked.
    let read = fresh("plans/secret.md").read(&doc("plans/secret.md")).await;
    assert_eq!(read.unwrap().content, "inside");

    // A write lands in the walked directory, never behind the new link.
    let store = fresh("plans/secret.md");
    let condition = WriteCondition::Matches(inside.clone());
    store
        .write(&doc("plans/secret.md"), "edited", &condition)
        .await
        .unwrap();
    let moved = root.join("plans-moved/secret.md");
    assert_eq!(std::fs::read_to_string(&moved).unwrap(), "edited");
    let store = fresh("plans/new.md");
    store
        .write(&doc("plans/new.md"), "new", &WriteCondition::Absent)
        .await
        .unwrap();
    assert!(root.join("plans-moved/new.md").exists());

    // A listing that has entered `plans` lists the directory it opened.
    let listed = fresh("plans").list().await.unwrap();
    let revisions = listed
        .iter()
        .map(|e| e.revision.clone())
        .collect::<Vec<_>>();
    assert_eq!(revisions, [inside]);

    assert_eq!(
        std::fs::read_to_string(outside.join("secret.md")).unwrap(),
        "secret"
    );
    assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 1);
}

#[tokio::test]
async fn project_ids_differing_only_in_case_keep_separate_documents() {
    let dir = tempfile::tempdir().unwrap();
    let documents = ProjectDocuments::new(dir.path().join("projects"));
    let upper = documents.store("ProjectA").unwrap();
    let lower = documents.store("projecta").unwrap();
    upper
        .write(&doc("notes.md"), "upper", &WriteCondition::Absent)
        .await
        .unwrap();

    let read = lower.read(&doc("notes.md")).await;
    assert!(matches!(read, Err(DocumentError::NotFound)), "{read:?}");
    lower
        .write(&doc("notes.md"), "lower", &WriteCondition::Absent)
        .await
        .unwrap();
    assert_eq!(upper.read(&doc("notes.md")).await.unwrap().content, "upper");
    assert_eq!(lower.read(&doc("notes.md")).await.unwrap().content, "lower");
}

#[test]
fn project_directory_names_survive_case_folding() {
    assert_eq!(dir_name("projecta"), "projecta");
    assert_eq!(dir_name("ProjectA"), "_project_a");
    assert_eq!(dir_name("a_b-9"), "a__b-9");
    assert_eq!(dir_name("_A"), "___a");
    assert_eq!(dir_name("rgoM5Z"), "rgo_m5_z");
}

#[tokio::test]
async fn invalid_project_ids_are_refused() {
    let documents = Arc::new(ProjectDocuments::new("/nonexistent".into()));
    for project in ["", "..", "../p1", "p1/docs", "p1\\x", "é"] {
        assert!(
            matches!(
                documents.store(project),
                Err(DocumentError::InvalidProject(_))
            ),
            "{project:?}"
        );
    }
}
