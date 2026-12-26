//! Files a capture could miss or refuse by mistake: racy edits, dirty
//! submodules, the project's own worktrees and personal Git settings.

use std::path::{Path, PathBuf};

use super::test_support::{Fixture, git, repo_state, write};
use super::*;

async fn prepare(fx: &Fixture) -> ContinuationResult<PreparedContinuation> {
    let advert = advertise_destination(&fx.server).await.unwrap();
    prepare_continuation(&fx.mac, &advert, &[]).await
}

fn refused(result: ContinuationResult<PreparedContinuation>) -> (String, UnsupportedKind) {
    match result {
        Err(ContinuationError::UnsupportedEntry { path, kind }) => (path, kind),
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn unstaged(prepared: &PreparedContinuation) -> Vec<&str> {
    let items = prepared.review.unstaged.items.iter();
    items.map(|change| change.path.as_str()).collect()
}

/// Stages `path`, then rewrites it with text of the same size. Every time stamp
/// stays the same, as when both happen within one tick of the file clock.
async fn edit_right_after_staging(dir: &Path, path: &str, staged: &str, edited: &str) {
    let at = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
    let stamp = |file: PathBuf| {
        let handle = std::fs::File::options().write(true).open(file).unwrap();
        handle.set_modified(at).unwrap();
    };
    git(dir, &["config", "core.trustctime", "false"]).await;
    write(dir, path, staged).await;
    stamp(dir.join(path));
    git(dir, &["add", "."]).await;
    write(dir, path, edited).await;
    stamp(dir.join(path));
    stamp(dir.join(".git/index"));
}

#[tokio::test]
async fn an_edit_right_after_staging_is_captured() {
    let fx = Fixture::new().await;
    edit_right_after_staging(&fx.mac, "a.txt", "one\n", "two\n").await;

    assert_eq!(unstaged(&prepare(&fx).await.unwrap()), ["a.txt"]);
}

/// A racy index makes Git compare contents, which would start the filter.
#[tokio::test]
async fn a_filter_never_starts_for_a_racy_file() {
    let fx = Fixture::new().await;
    let ran = fx.mac.join(".git/filter-ran");
    write(&fx.mac, ".gitattributes", "a.txt filter=spy\n").await;
    edit_right_after_staging(&fx.mac, "a.txt", "one\n", "two\n").await;
    let clean = format!("touch '{}'; cat", ran.display());
    git(&fx.mac, &["config", "filter.spy.clean", &clean]).await;

    let (path, kind) = refused(prepare(&fx).await);
    assert_eq!((path.as_str(), kind), ("a.txt", UnsupportedKind::Filtered));
    assert!(!ran.exists());
}

/// Gives `mac` a committed submodule at `lib`, known to `server` too.
async fn with_submodule(fx: &Fixture) -> PathBuf {
    let origin = fx.mac.parent().unwrap().join("lib-origin");
    git(
        fx.mac.parent().unwrap(),
        &["clone", "-q", "mac", "lib-origin"],
    )
    .await;
    let url = origin.to_string_lossy().into_owned();
    let add = ["-c", "protocol.file.allow=always", "submodule", "add", "-q"];
    git(&fx.mac, &[&add[..], &[&url, "lib"]].concat()).await;
    git(&fx.mac, &["commit", "-q", "-m", "add lib"]).await;
    git(&fx.server, &["pull", "-q", "origin", "main"]).await;
    fx.mac.join("lib")
}

#[tokio::test]
async fn uncommitted_work_inside_a_submodule_is_refused() {
    let fx = Fixture::new().await;
    let lib = with_submodule(&fx).await;
    prepare(&fx).await.unwrap();

    write(&lib, "a.txt", "edited\n").await;
    let expected = ("lib".to_string(), UnsupportedKind::Submodule);
    assert_eq!(refused(prepare(&fx).await), expected, "edited file");
    git(&lib, &["checkout", "-q", "a.txt"]).await;

    git(&lib, &["config", "status.showUntrackedFiles", "no"]).await;
    git(&fx.mac, &["config", "submodule.lib.ignore", "all"]).await;
    write(&lib, "new.txt", "new\n").await;
    let before = repo_state(&fx.mac).await;
    assert_eq!(refused(prepare(&fx).await), expected, "new file");
    assert_eq!(repo_state(&fx.mac).await, before);
}

#[tokio::test]
async fn a_submodule_filter_never_starts() {
    let fx = Fixture::new().await;
    let lib = with_submodule(&fx).await;
    let ran = fx.mac.join(".git/filter-ran");
    let clean = format!("touch '{}'; cat", ran.display());
    git(&lib, &["config", "filter.spy.clean", &clean]).await;
    let attributes = fx.mac.join(".git/modules/lib/info/attributes");
    tokio::fs::create_dir_all(attributes.parent().unwrap())
        .await
        .unwrap();
    tokio::fs::write(attributes, "a.txt filter=spy\n")
        .await
        .unwrap();
    write(&lib, "a.txt", "z\n").await;

    let expected = ("lib/a.txt".to_string(), UnsupportedKind::Filtered);
    assert_eq!(refused(prepare(&fx).await), expected);
    assert!(!ran.exists());
}

#[tokio::test]
async fn the_projects_own_worktrees_stay_behind_and_a_foreign_one_is_refused() {
    let fx = Fixture::new().await;
    for path in ["trees/[a]*", "trees/plain", ".worktrees/ignored"] {
        git(&fx.mac, &["worktree", "add", "-q", "--detach", path]).await;
        write(&fx.mac.join(path), "wip.txt", "elsewhere\n").await;
    }
    write(&fx.mac, "trees/a/notes.txt", "moves\n").await;
    assert_eq!(
        unstaged(&prepare(&fx).await.unwrap()),
        ["trees/a/notes.txt"]
    );

    // A registration whose folder now holds ordinary files hides nothing.
    let plain = fx.mac.join("trees/plain");
    tokio::fs::remove_file(plain.join(".git")).await.unwrap();
    let found = prepare(&fx).await.unwrap();
    assert!(unstaged(&found).contains(&"trees/plain/wip.txt"));

    let nested = fx.mac.join("trees/other");
    git(&fx.mac, &["clone", "-q", ".", "trees/other"]).await;
    assert!(nested.exists());
    let expected = ("trees/other".to_string(), UnsupportedKind::Submodule);
    assert_eq!(refused(prepare(&fx).await), expected);
}

#[tokio::test]
async fn a_signed_commit_is_listed_by_its_id_when_the_log_shows_signatures() {
    let fx = Fixture::new().await;
    git(&fx.mac, &["config", "log.showSignature", "true"]).await;
    let tree = git(&fx.mac, &["rev-parse", "HEAD^{tree}"]).await;
    let parent = git(&fx.mac, &["rev-parse", "HEAD"]).await;
    let who = "Test <test@test.com> 1 +0000";
    let signature = "-----BEGIN SSH SIGNATURE-----\n U1NIU0lH\n -----END SSH SIGNATURE-----";
    let commit = format!(
        "tree {tree}\nparent {parent}\nauthor {who}\ncommitter {who}\ngpgsig {signature}\n\nsigned\n"
    );
    write(&fx.mac, ".git/signed", &commit).await;
    let store = ["hash-object", "-t", "commit", "-w", ".git/signed"];
    let signed = git(&fx.mac, &store).await;
    git(&fx.mac, &["update-ref", "HEAD", &signed]).await;

    let listed = prepare(&fx).await.unwrap().review.commits.items;
    let expected = CommitSummary {
        sha: signed,
        subject: "signed".into(),
    };
    assert_eq!(listed, [expected]);
}

#[tokio::test]
async fn personal_ignore_rules_at_the_destination_do_not_hide_what_arrived() {
    let fx = Fixture::new().await;
    write(&fx.mac, "notes/plan.md", "plan\n").await;
    write(&fx.mac, "todo.tmp", "todo\n").await;
    write(&fx.server, ".git/info/exclude", "notes/\n").await;
    let personal = fx.server.join(".git/personal-ignore");
    tokio::fs::write(&personal, "*.tmp\n").await.unwrap();
    let personal = personal.to_string_lossy().into_owned();
    git(&fx.server, &["config", "core.excludesFile", &personal]).await;

    let payload = prepare(&fx).await.unwrap().payload;
    let fingerprint = payload.manifest.fingerprint.clone();
    let target = fx.target("ignored");
    import_continuation(&target, &payload, &fingerprint)
        .await
        .unwrap();
    let moved = fx.moved_path("ignored");
    let advert = DestinationAdvert {
        object_format: "sha1".into(),
        tips: vec![payload.manifest.base.clone()],
    };
    recheck_source(&moved, &advert, &[], &fingerprint)
        .await
        .unwrap();

    write(&moved, "notes/plan.md", "edited\n").await;
    let changed = recheck_source(&moved, &advert, &[], &fingerprint).await;
    assert!(matches!(changed, Err(ContinuationError::SourceChanged)));
    let review = review_checkout(&moved, &advert).await.unwrap();
    assert_eq!(review.unstaged.total, 2);
    assert_eq!(review.ignored.total, 0);
    let base = &payload.manifest.base;
    let edited = discard_continuation(&target, base, &fingerprint).await;
    assert!(matches!(edited, Err(ContinuationError::SourceChanged)));

    write(&moved, "notes/plan.md", "plan\n").await;
    write(&moved, "notes/own.md", "mine\n").await;
    let added = discard_continuation(&target, base, &fingerprint).await;
    assert!(matches!(added, Err(ContinuationError::SourceChanged)));
    tokio::fs::remove_file(moved.join("notes/own.md"))
        .await
        .unwrap();
    discard_continuation(&target, base, &fingerprint)
        .await
        .unwrap();
    assert!(!moved.exists());
}
