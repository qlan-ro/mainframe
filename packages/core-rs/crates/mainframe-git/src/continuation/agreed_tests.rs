use super::super::advertise_destination;
use super::super::test_support::{Fixture, git, write};
use super::*;

/// What `mac` would send now, compared with what was agreed to before.
async fn offer(fx: &Fixture, agreed: Option<&AgreedContent>) -> PreparedOffer {
    let advert = advertise_destination(&fx.server).await.unwrap();
    prepare_offer(&fx.mac, &advert, None, agreed).await.unwrap()
}

fn items(listing: &Listing<String>) -> Vec<&str> {
    listing.items.iter().map(String::as_str).collect()
}

#[tokio::test]
async fn ordinary_work_after_the_offer_needs_no_new_word() {
    let fx = Fixture::new().await;
    write(&fx.mac, "a.txt", "before").await;
    let first = offer(&fx, None).await;
    assert!(first.unseen.is_empty());
    write(&fx.mac, "a.txt", "after").await;
    write(&fx.mac, "src/new.txt", "new").await;
    git(&fx.mac, &["add", "."]).await;
    git(&fx.mac, &["commit", "-qm", "later"]).await;
    write(&fx.mac, "local.env", "TOKEN=1").await;
    let later = offer(&fx, Some(&first.agreeing)).await;
    assert!(later.unseen.is_empty(), "{:?}", later.unseen);
    assert_eq!(later.prepared.review.commits.total, 1);
    assert_eq!(items(&later.prepared.review.ignored), ["local.env"]);
}

#[tokio::test]
async fn what_the_rules_kept_back_at_the_offer_stays_unseen_when_they_change() {
    let fx = Fixture::new().await;
    write(&fx.mac, ".gitignore", "*.log\ndist/\n").await;
    write(&fx.mac, "old.log", "x").await;
    write(&fx.mac, "venv/.gitignore", "*\n").await;
    write(&fx.mac, "venv/lib.py", "x").await;
    write(&fx.mac, ".git/info/exclude", "notes.md\n").await;
    let first = offer(&fx, None).await;

    write(&fx.mac, ".gitignore", "").await;
    write(&fx.mac, ".git/info/exclude", "").await;
    tokio::fs::remove_file(fx.mac.join("venv/.gitignore"))
        .await
        .unwrap();
    write(&fx.mac, "dist/app.js", "made after the offer").await;
    write(&fx.mac, "deep/new.log", "made after the offer").await;
    write(&fx.mac, "notes.md", "private").await;
    write(&fx.mac, "fine.txt", "ordinary").await;
    let later = offer(&fx, Some(&first.agreeing)).await;
    let kept = [
        "deep/new.log",
        "dist/app.js",
        "notes.md",
        "old.log",
        "venv/lib.py",
    ];
    assert_eq!(items(&later.unseen.excluded), kept);

    let again = offer(&fx, Some(&later.agreeing)).await;
    assert!(again.unseen.is_empty(), "confirming it settles it");
}

#[tokio::test]
async fn an_ignored_file_that_was_forced_into_a_commit_is_unseen() {
    let fx = Fixture::new().await;
    write(&fx.mac, "seen.env", "A=1").await;
    let first = offer(&fx, None).await;
    write(&fx.mac, "seen.env", "A=2").await;
    write(&fx.mac, "local.env", "TOKEN=1").await;
    write(&fx.mac, "id_rsa", "key").await;
    git(&fx.mac, &["add", "-f", "local.env"]).await;
    git(&fx.mac, &["commit", "-qm", "oops"]).await;
    git(&fx.mac, &["rm", "-q", "local.env"]).await;
    let later = offer(&fx, Some(&first.agreeing)).await;
    assert_eq!(items(&later.unseen.excluded), ["local.env"]);
    assert_eq!(items(&later.unseen.secrets), ["id_rsa"]);
    let again = offer(&fx, Some(&later.agreeing)).await;
    assert!(again.unseen.is_empty(), "{:?}", again.unseen);
}

#[tokio::test]
async fn a_tracked_file_that_a_rule_names_was_never_kept_back() {
    let fx = Fixture::new().await;
    write(&fx.mac, "dist/kept.js", "1").await;
    git(&fx.mac, &["add", "."]).await;
    git(&fx.mac, &["commit", "-qm", "track it"]).await;
    git(&fx.server, &["pull", "-q"]).await;
    write(&fx.mac, ".gitignore", "dist/\n").await;
    let first = offer(&fx, None).await;
    write(&fx.mac, "dist/kept.js", "2").await;
    let later = offer(&fx, Some(&first.agreeing)).await;
    assert!(later.unseen.is_empty(), "{:?}", later.unseen);
}

#[tokio::test]
async fn the_agreement_survives_being_stored() {
    let fx = Fixture::new().await;
    let first = offer(&fx, None).await.agreeing;
    let json = serde_json::to_string(&first).unwrap();
    assert_eq!(serde_json::from_str::<AgreedContent>(&json).unwrap(), first);
}

#[tokio::test]
async fn a_file_kept_back_at_the_offer_stays_behind_until_git_tracks_it() {
    let fx = Fixture::new().await;
    let keys = ["app/.env".to_owned()];
    write(&fx.mac, "app/.env", "TOKEN=1").await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let first = prepare_offer(&fx.mac, &advert, Some(&keys), None).await;
    let first = first.unwrap();
    assert_eq!(items(&first.prepared.review.left_out), keys);

    write(&fx.mac, "app/.env", "TOKEN=2").await;
    write(&fx.mac, "fine.txt", "ordinary").await;
    let later = offer(&fx, Some(&first.agreeing)).await;
    assert!(later.unseen.is_empty(), "{:?}", later.unseen);
    assert_eq!(items(&later.prepared.review.left_out), keys);
    assert!(later.prepared.review.secrets.items.is_empty());

    git(&fx.mac, &["add", "."]).await;
    let tracked = offer(&fx, Some(&later.agreeing)).await;
    assert_eq!(items(&tracked.unseen.excluded), keys);
    assert_eq!(tracked.prepared.review.left_out.total, 0);
    let again = offer(&fx, Some(&tracked.agreeing)).await;
    assert!(again.unseen.is_empty(), "confirming it settles it");
}
