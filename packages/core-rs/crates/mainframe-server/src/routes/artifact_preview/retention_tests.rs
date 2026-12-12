use super::*;
use std::fs::File;

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

fn age_path(path: &FsPath, age: Duration) {
    let modified = SystemTime::now() - age;
    let file = File::open(path).expect("open");
    file.set_modified(modified).expect("set modified");
}

/// A cached artifact of `bytes`, last opened `days` ago.
fn cached(cache: &FsPath, name: &str, days: u32, bytes: usize) {
    let version = cache.join(name).join("1");
    std::fs::create_dir_all(&version).expect("mkdir");
    std::fs::write(version.join("page.html"), vec![b'x'; bytes]).expect("write");
    std::fs::write(version.join(META_FILE), "").expect("write");
    age_path(&version.join(META_FILE), DAY * days);
}

#[tokio::test]
async fn tidying_drops_idle_artifacts_then_the_oldest_until_the_cache_fits() {
    type Artifacts = &'static [(&'static str, u32, usize)];
    let (idle, sized): (Artifacts, Artifacts) = (
        &[("a", 31, 1), ("b", 29, 1)],
        &[("newest", 1, 40), ("oldest", 3, 40), ("middle", 2, 40)],
    );
    for (case, artifacts, opened, cap, kept) in [
        ("idle past the limit", idle, "none", u64::MAX, &["b"][..]),
        ("over the cap", sized, "none", 50, &["newest"]),
        (
            "the one just opened",
            &[("huge", 40, 1_000)],
            "huge",
            10,
            &["huge"],
        ),
        (
            "recent and under the cap",
            &[("a", 1, 10), ("b", 2, 10)],
            "none",
            100,
            &["a", "b"],
        ),
    ] {
        let dir = tempfile::tempdir().expect("tempdir");
        for (name, days, bytes) in artifacts {
            cached(dir.path(), name, *days, *bytes);
        }
        let opened = dir.path().join(opened);
        tidy_cache(dir.path(), &opened, SystemTime::now(), cap).await;
        let mut left = children(dir.path()).await;
        left.sort();
        assert_eq!(
            left,
            kept.iter()
                .map(|name| dir.path().join(name))
                .collect::<Vec<_>>(),
            "{case}"
        );
    }
}

#[tokio::test]
async fn abandoned_downloads_and_stale_helper_sessions_go_and_live_ones_stay() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = std::fs::canonicalize(dir.path()).expect("canonical");
    let (cache, spool) = (root.join("data/artifact-cache"), root.join("claude-501"));
    std::fs::create_dir_all(&cache).expect("mkdir");
    std::fs::create_dir_all(&spool).expect("mkdir");
    let sessions = helper_sessions(&cache, &spool).await.expect("sessions");
    assert_eq!(sessions.parent(), Some(spool.as_path()));
    assert!(sessions.to_string_lossy().ends_with("-data-artifact-cache"));

    let abandoned = [cache.join(".download-1-1"), sessions.join("stale")];
    let running = [cache.join(".download-1-2"), sessions.join("live")];
    for folder in abandoned.iter().chain(&running) {
        std::fs::create_dir_all(folder.join("scratchpad")).expect("mkdir");
    }
    for folder in &abandoned {
        age_path(folder, DAY);
    }
    tidy_cache(&cache, FsPath::new("none"), SystemTime::now(), u64::MAX).await;
    sweep_scratch(&sessions, SystemTime::now()).await;

    assert_eq!(abandoned.map(|folder| folder.exists()), [false, false]);
    assert_eq!(running.map(|folder| folder.exists()), [true, true]);
}
