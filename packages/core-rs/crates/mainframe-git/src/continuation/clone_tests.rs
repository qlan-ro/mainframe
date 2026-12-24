use std::sync::Mutex;

use super::super::test_support::{Fixture, git, write};
use super::*;

const ADDRESS: &str = "https://example.com/team/app.git";

fn request(folder: PathBuf) -> CloneRequest {
    CloneRequest {
        id: "clone_1".into(),
        remote: RemoteAddress::parse(ADDRESS).unwrap(),
        folder,
    }
}

/// Serves [`ADDRESS`] from the local repository `source`.
fn network(source: &Path) -> GitNetwork {
    GitNetwork::with_config(vec![
        format!("url.file://{}.insteadOf={ADDRESS}", source.display()),
        "protocol.file.allow=always".into(),
    ])
}

/// Creates the file `started` when it reaches [`ADDRESS`], which never answers.
fn silent(started: &Path) -> GitNetwork {
    let script = format!("touch {}; sleep 60 #", started.display());
    GitNetwork::with_config(vec![
        format!("url.ssh://example.com/.insteadOf={ADDRESS}"),
        format!("core.sshCommand={script}"),
    ])
}

fn never() -> std::future::Pending<()> {
    std::future::pending()
}

async fn entries(dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let mut listing = tokio::fs::read_dir(dir).await.unwrap();
    while let Some(entry) = listing.next_entry().await.unwrap() {
        found.push(entry.file_name().to_string_lossy().into_owned());
    }
    found.sort();
    found
}

#[tokio::test]
async fn clones_into_a_missing_or_empty_folder_and_reports_progress() {
    let fx = Fixture::new().await;
    let root = tempfile::tempdir().unwrap();
    let empty = root.path().join("empty");
    tokio::fs::create_dir(&empty).await.unwrap();
    for folder in [empty, root.path().join("new/deep/app")] {
        let seen = Mutex::new(Vec::new());
        let (network, request) = (network(&fx.mac), request(folder.clone()));
        let note = |progress| seen.lock().unwrap().push(progress);
        let outcome = clone_repository(&network, &request, never(), note).await;
        assert_eq!(outcome, CloneOutcome::Cloned);
        assert!(folder.join("a.txt").exists());
        let origin = git(&folder, &["config", "remote.origin.url"]).await;
        assert_eq!(origin, ADDRESS);
        let last = *seen.lock().unwrap().last().unwrap();
        assert_eq!(last.percent, Some(100));
    }
    assert_eq!(entries(root.path()).await, ["empty", "new"]);
}

#[tokio::test]
async fn a_refused_clone_leaves_the_folder_as_it_was() {
    let fx = Fixture::new().await;
    let root = tempfile::tempdir().unwrap();
    write(root.path(), "used/keep.txt", "mine\n").await;
    write(root.path(), "file", "mine\n").await;
    let missing = network(&root.path().join("nowhere"));
    let cases = [
        (network(&fx.mac), "used", GitRemoteFailure::FolderNotEmpty),
        (
            network(&fx.mac),
            "file",
            GitRemoteFailure::FolderUnavailable,
        ),
        (missing, "new/app", GitRemoteFailure::NoAccess),
        (
            GitNetwork::with_config(vec![format!("url.http://example.com/.insteadOf={ADDRESS}")]),
            "new/app",
            GitRemoteFailure::Failed,
        ),
    ];
    for (network, folder, reason) in cases {
        let request = request(root.path().join(folder));
        let outcome = clone_repository(&network, &request, never(), |_| {}).await;
        assert_eq!(outcome, CloneOutcome::Failed(reason), "{folder}");
        assert_eq!(entries(root.path()).await, ["file", "used"]);
    }
    assert_eq!(entries(&root.path().join("used")).await, ["keep.txt"]);
}

#[tokio::test]
async fn a_cancelled_clone_stops_git_and_removes_its_files() {
    let root = tempfile::tempdir().unwrap();
    let started = root.path().join("started");
    let request = request(root.path().join("new/app"));
    let cancel = async {
        while !started.exists() {
            tokio::task::yield_now().await;
        }
    };
    let begun = std::time::Instant::now();
    let outcome = clone_repository(&silent(&started), &request, cancel, |_| {}).await;
    assert_eq!(outcome, CloneOutcome::Cancelled);
    assert!(begun.elapsed() < std::time::Duration::from_secs(30));
    assert_eq!(entries(root.path()).await, ["started"]);
}

#[tokio::test]
async fn a_new_clone_removes_only_what_a_stopped_worker_left() {
    let fx = Fixture::new().await;
    let root = tempfile::tempdir().unwrap();
    let started = root.path().join("started");
    let (network, silent) = (network(&fx.mac), silent(&started));
    let running = CloneRequest {
        id: "running".into(),
        ..request(root.path().join("slow"))
    };
    let request = request(root.path().join("app"));
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let cancel = async { stopped.await.unwrap() };
    let slow = clone_repository(&silent, &running, cancel, |_| {});
    let next = async {
        while !started.exists() {
            tokio::task::yield_now().await;
        }
        let left = ".mainframe-clone-left/.git/objects/pack/tmp_pack";
        write(root.path(), left, "half\n").await;
        let outcome = clone_repository(&network, &request, never(), |_| {}).await;
        let found = entries(root.path()).await;
        stop.send(()).unwrap();
        (outcome, found)
    };
    let (slow, (outcome, found)) = tokio::join!(slow, next);
    assert_eq!(outcome, CloneOutcome::Cloned);
    assert_eq!(found, [".mainframe-clone-running", "app", "started"]);
    assert_eq!(slow, CloneOutcome::Cancelled);
}

#[test]
fn a_clone_folder_is_a_full_path_or_under_home() {
    let home = Path::new("/home/james");
    let folder = |named| clone_folder(named, Some(home)).ok();
    assert_eq!(folder("~/code/app"), Some("/home/james/code/app".into()));
    assert_eq!(folder("/srv/app/"), Some("/srv/app".into()));
    for bad in ["app", "../app", "/srv/../etc", "/", "", "--upload-pack=x"] {
        assert_eq!(folder(bad), None, "{bad}");
    }
}

#[test]
fn reads_progress_from_what_git_prints() {
    let line = "Receiving objects:  45% (90/200), 1.20 MiB | 2.00 MiB/s";
    let receiving = CloneProgress {
        phase: ClonePhase::Receiving,
        percent: Some(45),
    };
    assert_eq!(parse_progress(line), Some(receiving));
    assert_eq!(parse_progress("Cloning into 'app'..."), None);
    assert_eq!(parse_progress("remote: Counting objects: 5, done."), None);
}
