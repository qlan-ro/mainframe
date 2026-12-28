use super::test_support::{Fixture, git, repo_state, write};
use super::*;

/// J43 and X22: an unpushed commit, a staged file with further unstaged
/// edits, a deletion, a new file and an ignored local file.
async fn session_with_unpushed_work(fx: &Fixture) {
    write(&fx.mac, "a.txt", "a committed\n").await;
    git(&fx.mac, &["commit", "-q", "-am", "unpushed"]).await;
    write(&fx.mac, "a.txt", "a staged\n").await;
    git(&fx.mac, &["add", "a.txt"]).await;
    write(&fx.mac, "a.txt", "a staged then edited\n").await;
    tokio::fs::remove_file(fx.mac.join("b.txt")).await.unwrap();
    write(&fx.mac, "new/c.txt", "new file\n").await;
    write(&fx.mac, "local.env", "LOCAL_ONLY=1\n").await;
}

fn kinds(listing: &Listing<FileChange>) -> Vec<(ChangeKind, &str)> {
    listing
        .items
        .iter()
        .map(|c| (c.kind, c.path.as_str()))
        .collect()
}

async fn porcelain(dir: &std::path::Path) -> String {
    git(
        dir,
        &["--no-optional-locks", "status", "--porcelain=v1", "-uall"],
    )
    .await
}

#[tokio::test]
async fn moves_unpushed_staged_unstaged_deleted_and_new_files_once() {
    let fx = Fixture::new().await;
    session_with_unpushed_work(&fx).await;
    let mac_before = repo_state(&fx.mac).await;
    let mac_objects = git(&fx.mac, &["count-objects", "-v"]).await;
    let server_before = repo_state(&fx.server).await;
    let mac_head = git(&fx.mac, &["rev-parse", "HEAD"]).await;

    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let review = &prepared.review;
    assert_eq!(review.manifest.head, mac_head);
    assert_eq!(review.branch.as_deref(), Some("main"));
    assert_eq!(review.commits.total, 1);
    assert_eq!(review.commits.items[0].subject, "unpushed");
    assert_eq!(kinds(&review.staged), vec![(ChangeKind::Modified, "a.txt")]);
    assert_eq!(
        kinds(&review.unstaged),
        vec![
            (ChangeKind::Modified, "a.txt"),
            (ChangeKind::Deleted, "b.txt"),
            (ChangeKind::Added, "new/c.txt"),
        ]
    );
    assert_eq!(review.ignored.items, vec!["local.env"]);
    assert!(review.payload_bytes <= MAX_PAYLOAD_BYTES as u64);

    let fingerprint = review.manifest.fingerprint.clone();
    let imported = import_continuation(&fx.target("m1"), &prepared.payload, &fingerprint)
        .await
        .unwrap();
    let moved = fx.moved_path("m1").canonicalize().unwrap();
    assert_eq!(imported.worktree_path, moved);
    assert_eq!(git(&moved, &["rev-parse", "HEAD"]).await, mac_head);
    assert_eq!(
        git(&moved, &["rev-parse", "--abbrev-ref", "HEAD"]).await,
        "HEAD"
    );
    assert_eq!(
        porcelain(&moved).await,
        porcelain(&fx.mac).await.replace("?? local.env\n", "")
    );
    assert_eq!(
        git(&moved, &["diff", "--cached"]).await,
        git(&fx.mac, &["diff", "--cached"]).await
    );
    assert_eq!(git(&moved, &["diff"]).await, git(&fx.mac, &["diff"]).await);
    assert!(!moved.join("local.env").exists());

    assert_eq!(repo_state(&fx.mac).await, mac_before);
    assert_eq!(git(&fx.mac, &["count-objects", "-v"]).await, mac_objects);
    assert_eq!(repo_state(&fx.server).await, server_before);

    let again = import_continuation(&fx.target("m1"), &prepared.payload, &fingerprint).await;
    assert!(matches!(again, Err(ContinuationError::TargetExists(_))));
}

#[tokio::test]
async fn recheck_matches_until_the_source_changes() {
    let fx = Fixture::new().await;
    session_with_unpushed_work(&fx).await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let fingerprint = prepared.review.manifest.fingerprint;

    recheck_source(&fx.mac, &advert, &[], &fingerprint)
        .await
        .unwrap();
    let again = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    assert_eq!(again.payload.manifest, prepared.payload.manifest);

    let edits: [(&str, &str); 3] = [
        ("untracked file", "new/c.txt"),
        ("unstaged edit", "a.txt"),
        ("ignored file stays out", "local.env"),
    ];
    for (name, path) in edits {
        let before = tokio::fs::read_to_string(fx.mac.join(path)).await.unwrap();
        write(&fx.mac, path, "changed\n").await;
        let result = recheck_source(&fx.mac, &advert, &[], &fingerprint).await;
        if path == "local.env" {
            assert!(result.is_ok(), "{name}");
        } else {
            assert!(
                matches!(result, Err(ContinuationError::SourceChanged)),
                "{name}"
            );
        }
        write(&fx.mac, path, &before).await;
    }
}

#[tokio::test]
async fn status_reports_ready_and_discard_removes_only_the_continuation() {
    let fx = Fixture::new().await;
    session_with_unpushed_work(&fx).await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let fingerprint = prepared.review.manifest.fingerprint.clone();
    let target = fx.target("m2");

    let absent = continuation_status(&target, &fingerprint).await.unwrap();
    assert_eq!(absent, ContinuationStatus::Absent);
    let imported = import_continuation(&target, &prepared.payload, &fingerprint)
        .await
        .unwrap();
    let ready = continuation_status(&target, &fingerprint).await.unwrap();
    assert_eq!(ready, ContinuationStatus::Ready(imported));
    let other = continuation_status(&target, "other").await.unwrap();
    assert!(matches!(other, ContinuationStatus::Incomplete { .. }));

    let keep = fx.moved_path("m2").join("local-note.md");
    tokio::fs::write(&keep, "created after staging")
        .await
        .unwrap();
    assert!(matches!(
        discard_continuation(&target, &prepared.payload.manifest.base, &fingerprint).await,
        Err(ContinuationError::SourceChanged)
    ));
    assert_eq!(
        tokio::fs::read_to_string(&keep).await.unwrap(),
        "created after staging"
    );
    tokio::fs::remove_file(keep).await.unwrap();
    discard_continuation(&target, &prepared.payload.manifest.base, &fingerprint)
        .await
        .unwrap();
    assert!(!fx.moved_path("m2").exists());
    assert!(fx.server.join("a.txt").exists());
    let gone = continuation_status(&target, &fingerprint).await.unwrap();
    assert_eq!(gone, ContinuationStatus::Absent);
}

#[tokio::test]
async fn moves_a_session_running_in_a_linked_worktree() {
    let fx = Fixture::new().await;
    let linked = fx.mac.with_file_name("linked");
    let linked_arg = linked.to_string_lossy().into_owned();
    git(
        &fx.mac,
        &["worktree", "add", "-q", "-b", "topic", &linked_arg],
    )
    .await;
    write(&linked, "topic.txt", "topic\n").await;
    git(&linked, &["add", "topic.txt"]).await;
    write(&linked, "a.txt", "edited in topic\n").await;

    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&linked, &advert, &[]).await.unwrap();
    assert_eq!(prepared.review.branch.as_deref(), Some("topic"));
    let fingerprint = prepared.review.manifest.fingerprint.clone();
    import_continuation(&fx.target("m3"), &prepared.payload, &fingerprint)
        .await
        .unwrap();
    assert_eq!(
        porcelain(&fx.moved_path("m3")).await,
        porcelain(&linked).await
    );
}

#[tokio::test]
async fn moves_a_branch_that_merged_the_base_branch() {
    let fx = Fixture::new().await;
    let commit = async |file: &str| {
        write(&fx.mac, file, "text\n").await;
        git(&fx.mac, &["add", "."]).await;
        git(&fx.mac, &["commit", "-q", "-m", file]).await;
    };
    git(&fx.mac, &["checkout", "-q", "-b", "feature"]).await;
    commit("first.txt").await;
    git(&fx.mac, &["checkout", "-q", "main"]).await;
    commit("upstream.txt").await;
    git(&fx.server, &["fetch", "-q", "origin", "main"]).await;
    git(&fx.mac, &["checkout", "-q", "feature"]).await;
    git(&fx.mac, &["merge", "-q", "--no-edit", "main"]).await;
    commit("last.txt").await;

    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let fingerprint = prepared.review.manifest.fingerprint.clone();
    import_continuation(&fx.target("m1"), &prepared.payload, &fingerprint)
        .await
        .unwrap();
    let moved = fx.moved_path("m1");
    for repo in [&fx.mac, &moved] {
        let log = git(repo, &["log", "--format=%s", "HEAD"]).await;
        assert_eq!(log.lines().count(), 5, "{log}");
    }
    assert!(moved.join("first.txt").exists() && moved.join("upstream.txt").exists());
}

#[tokio::test]
async fn edits_git_was_told_to_ignore_are_reviewed_and_moved() {
    for (flag, absent) in [("--skip-worktree", true), ("--assume-unchanged", false)] {
        let fx = Fixture::new().await;
        git(&fx.mac, &["update-index", flag, "a.txt"]).await;
        write(&fx.mac, "a.txt", "local\n").await;
        if absent {
            git(&fx.mac, &["update-index", flag, "b.txt"]).await;
            tokio::fs::remove_file(fx.mac.join("b.txt")).await.unwrap();
        }
        let flags = git(&fx.mac, &["ls-files", "-v"]).await;
        let advert = advertise_destination(&fx.server).await.unwrap();
        let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
        assert_eq!(
            kinds(&prepared.review.unstaged),
            vec![(ChangeKind::Modified, "a.txt")],
            "{flag}"
        );
        let fingerprint = prepared.review.manifest.fingerprint.clone();
        import_continuation(&fx.target("m1"), &prepared.payload, &fingerprint)
            .await
            .unwrap();
        let moved = tokio::fs::read_to_string(fx.moved_path("m1").join("a.txt")).await;
        assert_eq!(moved.unwrap(), "local\n", "{flag}");
        assert_eq!(git(&fx.mac, &["ls-files", "-v"]).await, flags, "{flag}");
    }
}

#[tokio::test]
async fn discard_removes_what_an_interrupted_import_left() {
    let fx = Fixture::new().await;
    session_with_unpushed_work(&fx).await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let manifest = &prepared.payload.manifest;
    let target = fx.target("m3");
    let path = fx.moved_path("m3");
    let marker = fx
        .server
        .join(".git/worktrees/move-m3/mainframe-continuation");
    let discard = || discard_continuation(&target, &manifest.base, &manifest.fingerprint);
    for left in ["folder", "linked", "partly written"] {
        if left == "folder" {
            tokio::fs::create_dir_all(&path).await.unwrap();
        } else {
            import_continuation(&target, &prepared.payload, &manifest.fingerprint)
                .await
                .unwrap();
            tokio::fs::remove_file(path.join("a.txt")).await.unwrap();
            match left {
                "linked" => tokio::fs::remove_file(&marker).await.unwrap(),
                _ => tokio::fs::write(&marker, "importing").await.unwrap(),
            }
            let status = continuation_status(&target, &manifest.fingerprint).await;
            let unfinished = matches!(status, Ok(ContinuationStatus::Incomplete { .. }));
            assert!(unfinished, "{left}: {status:?}");
        }
        discard().await.expect(left);
        assert!(!path.exists() && !marker.exists(), "{left}");
    }
}
