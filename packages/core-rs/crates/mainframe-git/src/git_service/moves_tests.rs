use std::time::{Duration, Instant};

use crate::git_service::test_support::{init_repo, real_service, sh};

#[tokio::test]
async fn a_file_moved_without_git_names_where_it_was_when_only_one_can_be_meant() {
    for (case, change, expected) in [
        (
            "moved",
            "mkdir -p 'n w'; mv a.txt 'n w/b.txt'",
            vec![("n w/b.txt", "a.txt")],
        ),
        (
            "moved and edited",
            "mv a.txt b.txt; echo two >> b.txt",
            vec![],
        ),
        (
            "one of two copies",
            "mv a.txt b.txt; cp b.txt c.txt",
            vec![],
        ),
        (
            "a copy, told apart by its name",
            "mkdir new; mv a.txt new/a.txt; cp new/a.txt c.txt",
            vec![("new/a.txt", "a.txt")],
        ),
        ("an empty file", "mv empty.txt b.txt", vec![]),
        ("deleted from the index", "git rm -q --cached a.txt", vec![]),
    ] {
        let tmp = tempfile::tempdir().unwrap();
        init_repo(tmp.path()).await;
        let files = "mkdir sub; echo one > a.txt; touch empty.txt; echo s > sub/s.txt";
        sh(
            tmp.path(),
            &format!("{files}; git add .; git commit -qm files"),
        )
        .await;
        sh(tmp.path(), change).await;

        // From a subfolder, as a project in a larger repository.
        let svc = real_service(&tmp.path().join("sub"));
        let mut tree = svc.working_tree().await.unwrap();
        let listed = tree.files.len();
        svc.name_moves(&mut tree).await;

        let moved: Vec<_> = tree
            .files
            .iter()
            .filter_map(|file| Some((file.entry.path.as_str(), file.entry.old_path.as_deref()?)))
            .collect();
        assert_eq!(moved, expected, "{case}");
        assert_eq!(tree.files.len(), listed, "{case}");
    }
}

#[tokio::test]
async fn a_moved_folder_of_thousands_of_files_is_paired_at_once() {
    const FILES: usize = 2000;
    let tmp = tempfile::tempdir().unwrap();
    init_repo(tmp.path()).await;
    std::fs::create_dir(tmp.path().join("old")).unwrap();
    for n in 0..FILES {
        std::fs::write(tmp.path().join(format!("old/{n}.txt")), format!("{n:05}")).unwrap();
    }
    sh(tmp.path(), "git add .; git commit -qm files; mv old new").await;
    let svc = real_service(tmp.path());
    let mut tree = svc.working_tree().await.unwrap();

    let started = Instant::now();
    svc.name_moves(&mut tree).await;
    let took = started.elapsed();

    let moved = tree.files.iter().filter_map(|file| {
        let old = file.entry.old_path.as_deref()?;
        Some((
            old.strip_prefix("old/")?,
            file.entry.path.strip_prefix("new/")?,
        ))
    });
    assert_eq!(moved.filter(|(old, new)| old == new).count(), FILES);
    // Comparing every file with every other one takes minutes.
    assert!(took < Duration::from_secs(15), "{took:?}");
}
