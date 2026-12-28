use super::super::test_support::{Fixture, git, repo_state, write};
use super::super::*;

fn paths(paths: &[&str]) -> Vec<String> {
    paths.iter().map(|path| (*path).to_owned()).collect()
}

fn named(listing: &Listing<FileChange>) -> Vec<&str> {
    let items = listing.items.iter();
    items.map(|change| change.path.as_str()).collect()
}

/// Names that a pattern would read otherwise, and one that is ignored or gone.
#[tokio::test]
async fn chosen_new_files_stay_behind_untouched_and_edits_to_them_change_nothing() {
    let fx = Fixture::new().await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    for file in [".env", "app/*.key", "app/a.key", "src/new.txt", "local.env"] {
        write(&fx.mac, file, "TOKEN=1").await;
    }
    let before = repo_state(&fx.mac).await;
    let keep = paths(&[".env", "app/*.key", "local.env", "gone.txt"]);

    let prepared = prepare_continuation(&fx.mac, &advert, &keep).await.unwrap();

    let review = prepared.review;
    assert_eq!(named(&review.unstaged), ["app/a.key", "src/new.txt"]);
    assert_eq!(review.left_out.items, [".env", "app/*.key", "local.env"]);
    assert!(review.secrets.items.is_empty());
    assert_eq!(repo_state(&fx.mac).await, before);

    write(&fx.mac, ".env", "TOKEN=2").await;
    let print = &review.manifest.fingerprint;
    let recheck = recheck_source(&fx.mac, &advert, &keep, print).await;
    recheck.unwrap();
    let all = recheck_source(&fx.mac, &advert, &[], print).await;
    assert!(matches!(all, Err(ContinuationError::SourceChanged)));

    let target = fx.target("m1");
    import_continuation(&target, &prepared.payload, print)
        .await
        .unwrap();
    assert!(fx.moved_path("m1").join("src/new.txt").exists());
    assert!(!fx.moved_path("m1").join(".env").exists());
}

#[tokio::test]
async fn only_a_new_file_that_no_commit_has_can_be_left_out() {
    let fx = Fixture::new().await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    write(&fx.mac, "old.env", "TOKEN=1").await;
    git(&fx.mac, &["add", "old.env"]).await;
    git(&fx.mac, &["commit", "-qm", "oops"]).await;
    git(&fx.mac, &["rm", "-q", "--cached", "old.env"]).await;
    write(&fx.mac, "staged.txt", "x").await;
    git(&fx.mac, &["add", "staged.txt"]).await;
    write(&fx.mac, "dir/new.txt", "x").await;

    let refused = [
        "a.txt",
        "staged.txt",
        "old.env",
        "dir",
        "dir/",
        "../mac/dir/new.txt",
        "",
    ];
    for path in refused {
        let kept = prepare_continuation(&fx.mac, &advert, &paths(&[path])).await;
        match kept {
            Err(ContinuationError::CannotLeaveOut(named)) => assert_eq!(named, path),
            other => panic!("{path}: {other:?}"),
        }
    }
}

/// An earlier move records its new files, so later captures track them.
#[tokio::test]
async fn a_file_that_arrived_with_an_earlier_move_can_stay_behind_on_the_next() {
    let fx = Fixture::new().await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    write(&fx.mac, ".env", "TOKEN=1").await;
    let first = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let target = fx.target("m1");
    import_continuation(&target, &first.payload, &first.review.manifest.fingerprint)
        .await
        .unwrap();

    let moved = fx.moved_path("m1");
    let advert = advertise_destination(&fx.mac).await.unwrap();
    let keep = paths(&[".env"]);
    let onward = prepare_continuation(&moved, &advert, &keep).await.unwrap();
    assert_eq!(onward.review.left_out.items, keep);
    assert!(onward.review.unstaged.items.is_empty());
    assert!(moved.join(".env").exists());
}
