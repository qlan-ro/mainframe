use mainframe_types::session_move::{GitRemoteFailure, MoveFetchStatus};

use super::test_support::{Fixture, git, incompressible, repo_state, write};
use super::*;

const MIB: usize = 1024 * 1024;

async fn commit(dir: &std::path::Path, file: &str, bytes: &[u8]) {
    tokio::fs::write(dir.join(file), bytes).await.unwrap();
    git(dir, &["add", "."]).await;
    git(dir, &["commit", "-q", "-m", file]).await;
}

#[tokio::test]
async fn a_fetch_keeps_an_old_clone_from_inflating_the_bundle() {
    let fx = Fixture::new().await;
    commit(&fx.mac, "published.dat", &incompressible(2 * MIB)).await;
    let origin = fx.mac.with_file_name("origin.git");
    let origin_arg = origin.to_string_lossy().into_owned();
    git(&fx.mac, &["clone", "-q", "--bare", ".", &origin_arg]).await;
    git(&fx.server, &["remote", "set-url", "origin", &origin_arg]).await;
    write(&fx.mac, "a.txt", "local edit\n").await;
    let size = async || {
        let advert = advertise_destination(&fx.server).await.unwrap();
        let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
        prepared.review.payload_bytes
    };

    assert!(size().await > 2 * MIB as u64);
    let network = GitNetwork::default();
    let fetched = fetch_destination(&fx.server, &network).await.unwrap();
    assert_eq!(fetched.status, MoveFetchStatus::Updated);
    assert!(size().await < 4096);
}

#[tokio::test]
async fn a_failed_fetch_is_reported_and_the_old_base_still_works() {
    let fx = Fixture::new().await;
    write(&fx.mac, "a.txt", "local edit\n").await;
    let gone = fx.mac.with_file_name("gone").to_string_lossy().into_owned();
    git(&fx.server, &["remote", "set-url", "origin", &gone]).await;
    let network = GitNetwork::default();
    let fetched = fetch_destination(&fx.server, &network).await.unwrap();
    assert_eq!(fetched.status, MoveFetchStatus::Failed);
    assert_eq!(fetched.reason, Some(GitRemoteFailure::NoAccess));
    let advert = advertise_destination(&fx.server).await.unwrap();
    assert!(prepare_continuation(&fx.mac, &advert, &[]).await.is_ok());
    git(&fx.server, &["remote", "remove", "origin"]).await;
    let fetched = fetch_destination(&fx.server, &network).await.unwrap();
    assert_eq!(fetched.status, MoveFetchStatus::NoRemote);
}

/// Streams `payload` through a pipe far smaller than the bundle.
async fn transfer(payload: &ContinuationPayload, dir: &std::path::Path) -> ContinuationPayload {
    let (mut near, far) = tokio::io::duplex(8 * 1024);
    let send = async {
        write_continuation(payload, &mut near).await.unwrap();
        drop(near);
    };
    let (received, ()) = tokio::join!(read_continuation(far, dir), send);
    received.unwrap()
}

#[tokio::test]
async fn moves_49_megabytes_and_refuses_51() {
    let fx = Fixture::new().await;
    let file = fx.mac.join("large.dat");
    let bytes = incompressible(51 * MIB);
    let advert = advertise_destination(&fx.server).await.unwrap();
    tokio::fs::write(&file, &bytes).await.unwrap();
    let before = repo_state(&fx.mac).await;
    let refused = prepare_continuation(&fx.mac, &advert, &[])
        .await
        .unwrap_err();
    assert!(refused.to_string().contains("50 MB"), "{refused}");
    assert!(refused.to_string().contains("Push the branch first"));
    assert_eq!(repo_state(&fx.mac).await, before);

    tokio::fs::write(&file, &bytes[..49 * MIB]).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let inbox = tempfile::tempdir().unwrap();
    let received = transfer(&prepared.payload, inbox.path()).await;
    let fingerprint = &prepared.payload.manifest.fingerprint;
    import_continuation(&fx.target("m1"), &received, fingerprint)
        .await
        .unwrap();
    let moved = tokio::fs::read(fx.moved_path("m1").join("large.dat")).await;
    assert!(moved.unwrap() == bytes[..49 * MIB]);
}

#[tokio::test]
async fn a_cut_or_damaged_stream_leaves_nothing_to_import() {
    let fx = Fixture::new().await;
    write(&fx.mac, "a.txt", "edited\n").await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let mut whole = Vec::new();
    write_continuation(&prepared.payload, &mut whole)
        .await
        .unwrap();
    let length = stream_length(&prepared.payload).unwrap();
    assert_eq!(length, whole.len() as u64);
    let mut damaged = whole.clone();
    *damaged.last_mut().unwrap() ^= 1;
    let mut foreign = whole.clone();
    foreign[0] = b'?';
    for bad in [&whole[..whole.len() - 1], &whole[..20], &damaged, &foreign] {
        let inbox = tempfile::tempdir().unwrap();
        assert!(read_continuation(bad, inbox.path()).await.is_err());
        assert!(load_continuation(inbox.path()).await.unwrap().is_none());
    }
    let inbox = tempfile::tempdir().unwrap();
    whole.extend(b"the next message on the same connection");
    let mut input = &whole[..];
    read_continuation(&mut input, inbox.path()).await.unwrap();
    assert!(input.starts_with(b"the next message"));
    let loaded = load_continuation(inbox.path()).await.unwrap().unwrap();
    assert_eq!(loaded.manifest, prepared.payload.manifest);
}

#[tokio::test]
async fn the_branch_keeps_its_name_or_takes_a_free_one() {
    let fx = Fixture::new().await;
    git(&fx.mac, &["checkout", "-q", "-b", "feat/review"]).await;
    commit(&fx.mac, "a.txt", b"committed\n").await;
    write(&fx.mac, "a.txt", "edited\n").await;
    let head = git(&fx.mac, &["rev-parse", "HEAD"]).await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let fingerprint = &prepared.payload.manifest.fingerprint;
    for (id, name) in [("m1", "feat/review"), ("m2", "feat/review-2")] {
        let target = fx.target(id);
        import_continuation(&target, &prepared.payload, fingerprint)
            .await
            .unwrap();
        for _ in 0..2 {
            let chosen = check_out_branch(&target, "feat/review").await.unwrap();
            assert_eq!(chosen, name);
        }
        let moved = fx.moved_path(id);
        assert_eq!(git(&moved, &["branch", "--show-current"]).await, name);
        assert_eq!(git(&moved, &["rev-parse", name]).await, head);
        assert_eq!(git(&moved, &["diff", "--stat"]).await.lines().count(), 2);
        recheck_source(&moved, &advert, &[], fingerprint)
            .await
            .unwrap();
        let onward = prepare_continuation(&moved, &advert, &[]).await.unwrap();
        assert_eq!(onward.review.branch.as_deref(), Some("feat/review"));
    }
    let numbered = fx.moved_path("m2");
    git(&numbered, &["branch", "-m", "other"]).await;
    let renamed = prepare_continuation(&numbered, &advert, &[]).await.unwrap();
    assert_eq!(renamed.review.branch.as_deref(), Some("other"));
}

#[tokio::test]
async fn a_branch_created_before_a_crash_is_reused() {
    let fx = Fixture::new().await;
    write(&fx.mac, "a.txt", "edited\n").await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
    let target = fx.target("m1");
    let fingerprint = &prepared.payload.manifest.fingerprint;
    import_continuation(&target, &prepared.payload, fingerprint)
        .await
        .unwrap();
    check_out_branch(&target, "topic").await.unwrap();
    git(&fx.moved_path("m1"), &["checkout", "-q", "--detach"]).await;
    let again = check_out_branch(&target, "topic").await.unwrap();
    assert_eq!(again, "topic");
    for bad in ["-b", "a..b", "HEAD", "a b", ""] {
        assert!(check_out_branch(&target, bad).await.is_err(), "{bad}");
    }
}

#[tokio::test]
async fn a_review_warns_about_new_secrets_even_past_the_listed_files() {
    let fx = Fixture::new().await;
    for n in 0..=MAX_REVIEW_ITEMS {
        write(&fx.mac, &format!("many/{n:04}.txt"), "x\n").await;
    }
    write(&fx.mac, "z/.env.local", "TOKEN=1\n").await;
    write(&fx.mac, "z/.env.example", "TOKEN=\n").await;
    write(&fx.mac, "z/deploy", "-----BEGIN PRIVATE KEY-----\nabc\n").await;
    write(&fx.mac, "local.env", "IGNORED=1\n").await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let review = prepare_continuation(&fx.mac, &advert, &[])
        .await
        .unwrap()
        .review;
    assert_eq!(review.secrets.items, ["z/.env.local", "z/deploy"]);
    assert_eq!(review.unstaged.items.len(), MAX_REVIEW_ITEMS);
    assert_eq!(review.unstaged.total, MAX_REVIEW_ITEMS + 4);
}

#[tokio::test]
async fn a_review_warns_about_every_secret_the_bundle_holds() {
    const KEY: &str = "-----BEGIN PRIVATE KEY-----\nabc\n";
    let fx = Fixture::new().await;
    let mac = &fx.mac;
    let add = async |path: &str, text: &str| {
        write(mac, path, text).await;
        git(mac, &["add", path]).await;
    };
    add("config/.env", "PORT=1\n").await;
    git(mac, &["commit", "-q", "-m", "the remote has this one"]).await;
    git(&fx.server, &["pull", "-q"]).await;
    add("committed/.env", "TOKEN=1\n").await;
    add("committed/deploy", KEY).await;
    git(mac, &["commit", "-q", "-m", "secrets"]).await;
    git(mac, &["rm", "-q", "committed/.env"]).await;
    git(mac, &["commit", "-q", "-m", "too late"]).await;
    add("staged/.env.local", "TOKEN=2\n").await;
    add("staged/key", KEY).await;
    write(mac, "staged/key", "no key any more\n").await;
    write(mac, "config/.env", "PORT=1\nTOKEN=3\n").await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let review = prepare_continuation(mac, &advert, &[])
        .await
        .unwrap()
        .review;
    let expected = [
        "committed/.env",
        "committed/deploy",
        "config/.env",
        "staged/.env.local",
        "staged/key",
    ];
    assert_eq!(review.secrets.items, expected);
}

#[tokio::test]
async fn merging_what_the_destination_has_brings_no_warning() {
    let fx = Fixture::new().await;
    git(&fx.mac, &["checkout", "-q", "-b", "feature"]).await;
    write(&fx.mac, "work.txt", "work\n").await;
    git(&fx.mac, &["add", "."]).await;
    git(&fx.mac, &["commit", "-q", "-m", "work"]).await;
    git(&fx.mac, &["checkout", "-q", "main"]).await;
    write(&fx.mac, "ci/.env", "PORT=1\n").await;
    git(&fx.mac, &["add", "."]).await;
    git(&fx.mac, &["commit", "-q", "-m", "on main"]).await;
    git(&fx.server, &["pull", "-q"]).await;
    git(&fx.mac, &["checkout", "-q", "feature"]).await;
    git(&fx.mac, &["merge", "-q", "--no-edit", "main"]).await;
    let advert = advertise_destination(&fx.server).await.unwrap();
    let review = prepare_continuation(&fx.mac, &advert, &[])
        .await
        .unwrap()
        .review;
    assert_eq!(review.commits.total, 2);
    assert_eq!(review.secrets.items, Vec::<String>::new());
}

#[tokio::test]
async fn the_source_remote_travels_without_its_credentials() {
    let fx = Fixture::new().await;
    assert_eq!(source_remote(&fx.mac).await.unwrap(), None);
    let add = |name: &'static str, url: &'static str| {
        let mac = fx.mac.clone();
        async move { git(&mac, &["remote", "add", name, url]).await }
    };
    add("fork", "https://james:s3cret@example.com/fork.git").await;
    add("origin", "git@example.com:team/app.git").await;
    let remote = source_remote(&fx.mac).await.unwrap().unwrap();
    assert_eq!(remote.address.as_str(), "git@example.com:team/app.git");
    git(&fx.mac, &["config", "branch.main.remote", "fork"]).await;
    let remote = source_remote(&fx.mac).await.unwrap().unwrap();
    assert_eq!(remote.name, "fork");
    assert_eq!(remote.address.as_str(), "https://example.com/fork.git");
}
