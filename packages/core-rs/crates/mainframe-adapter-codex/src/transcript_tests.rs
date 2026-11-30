use super::*;
use std::fs;
use tempfile::tempdir;

const THREAD_ID: &str = "thread-abc";

fn lookup_with(
    rollout_path: Option<String>,
) -> impl Fn(&[String]) -> HashMap<String, AgentMetadata> {
    move |_ids: &[String]| {
        let mut m = HashMap::new();
        m.insert(
            THREAD_ID.to_string(),
            AgentMetadata {
                nickname: None,
                role: None,
                rollout_path: rollout_path.clone(),
            },
        );
        m
    }
}

fn make_root() -> (tempfile::TempDir, PathBuf) {
    let root = tempdir().unwrap();
    let day_dir = root.path().join("2026").join("07").join("08");
    fs::create_dir_all(&day_dir).unwrap();
    let rollout = day_dir.join(format!("rollout-2026-07-08-{THREAD_ID}.jsonl"));
    fs::write(&rollout, "{\"type\":\"response_item\"}\n").unwrap();
    (root, rollout)
}

#[tokio::test]
async fn locate_finds_rollout_when_registry_row_has_no_rollout_path() {
    let (root, rollout) = make_root();
    let lookup = lookup_with(None);
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(root.path().to_path_buf()),
    };
    assert_eq!(
        locate_codex_transcript(THREAD_ID, Some(&deps)).await,
        Some(present(&rollout.canonicalize().unwrap()))
    );
}

#[tokio::test]
async fn locate_returns_present_when_the_rollout_exists_inside_root() {
    let (root, rollout) = make_root();
    let lookup = lookup_with(Some(rollout.to_string_lossy().into_owned()));
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(root.path().to_path_buf()),
    };
    let resolved = tokio::fs::canonicalize(&rollout).await.unwrap();
    assert_eq!(
        locate_codex_transcript(THREAD_ID, Some(&deps)).await,
        Some(TranscriptLocation::Present(
            resolved.to_string_lossy().into_owned()
        ))
    );
}

#[tokio::test]
async fn locate_returns_missing_when_the_rollout_was_deleted() {
    let (root, rollout) = make_root();
    fs::remove_file(rollout).unwrap();
    let gone = root
        .path()
        .join("2026")
        .join("07")
        .join("08")
        .join(format!("rollout-gone-{THREAD_ID}.jsonl"));
    let lookup = lookup_with(Some(gone.to_string_lossy().into_owned()));
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(root.path().to_path_buf()),
    };
    assert_eq!(
        locate_codex_transcript(THREAD_ID, Some(&deps)).await,
        Some(TranscriptLocation::Missing)
    );
}

#[tokio::test]
async fn locate_returns_missing_when_rollout_and_registry_row_are_gone() {
    let (root, rollout) = make_root();
    fs::remove_file(rollout).unwrap();
    let lookup = |_ids: &[String]| HashMap::new();
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(root.path().to_path_buf()),
    };
    assert_eq!(
        locate_codex_transcript(THREAD_ID, Some(&deps)).await,
        Some(TranscriptLocation::Missing)
    );
}

#[tokio::test]
async fn locate_returns_none_when_rollout_resolves_outside_root() {
    let (root, _rollout) = make_root();
    let outside = tempdir().unwrap();
    let outside_file = outside.path().join("rollout-x.jsonl");
    fs::write(&outside_file, "x\n").unwrap();
    let lookup = lookup_with(Some(outside_file.to_string_lossy().into_owned()));
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(root.path().to_path_buf()),
    };
    assert_eq!(locate_codex_transcript(THREAD_ID, Some(&deps)).await, None);
}

#[tokio::test]
async fn stale_index_is_resolved_once_per_open() {
    let (root, rollout) = make_root();
    let stale = lookup_with(Some(
        rollout.with_extension("old").to_string_lossy().into_owned(),
    ));
    let calls = std::sync::atomic::AtomicUsize::new(0);
    let lookup = |ids: &[String]| {
        calls.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        stale(ids)
    };
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(root.path().to_path_buf()),
    };
    let actual = present(&rollout.canonicalize().unwrap());
    mainframe_adapter_api::transcript_lookup::scope(async {
        assert_eq!(
            locate_codex_transcript(THREAD_ID, Some(&deps)).await,
            Some(actual.clone())
        );
        fs::remove_file(&rollout).unwrap();
        assert_eq!(
            locate_codex_transcript(THREAD_ID, Some(&deps)).await,
            Some(actual)
        );
    })
    .await;
    assert_eq!(calls.load(std::sync::atomic::Ordering::Relaxed), 1);
    assert_eq!(
        locate_codex_transcript(THREAD_ID, Some(&deps)).await,
        Some(TranscriptLocation::Missing)
    );
}

#[tokio::test]
async fn locate_finds_deep_rollouts_in_both_trees() {
    for tree in ["sessions", "archived_sessions"] {
        let root = tempdir().unwrap();
        let nested = root.path().join(tree).join("2026/07/08/restored");
        fs::create_dir_all(&nested).unwrap();
        let rollout = nested.join(format!("rollout-restored-{THREAD_ID}.jsonl"));
        fs::write(&rollout, "").unwrap();
        let lookup = lookup_with(None);
        let deps = CodexTranscriptDeps {
            lookup: Some(&lookup),
            sessions_root: Some(root.path().join("sessions")),
        };
        assert_eq!(
            locate_codex_transcript(THREAD_ID, Some(&deps)).await,
            Some(present(&rollout.canonicalize().unwrap()))
        );
    }
}
