use super::*;
use serde_json::json;

#[test]
fn path_resolve_absolute_passthrough() {
    assert_eq!(path_resolve("/proj/dir", "/abs/plan.md"), "/abs/plan.md");
}

#[test]
fn path_resolve_collapses_dotdot() {
    assert_eq!(path_resolve("/proj/dir", "../plan.md"), "/proj/plan.md");
}

#[tokio::test]
async fn missing_session_returns_empty() {
    assert!(
        load_history("no-such-session-xyz", "/tmp/no-such-project-xyz", None)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        extract_plan_file_paths("no-such-session-xyz", "/tmp/no-such-project-xyz", None)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(
        extract_skill_file_paths("no-such-session-xyz", "/tmp/no-such-project-xyz", None)
            .await
            .unwrap()
            .is_empty()
    );
}

fn assistant_line(uuid: &str, text: &str, extra: Value) -> String {
    let mut entry = json!({
        "type": "assistant",
        "uuid": uuid,
        "timestamp": "2026-09-25T00:00:00Z",
        "message": { "content": [{ "type": "text", "text": text }] },
    });
    if let Some(o) = extra.as_object() {
        for (k, v) in o {
            entry[k] = v.clone();
        }
    }
    entry.to_string()
}

fn assistant_text(msg: &ChatMessage) -> &str {
    match &msg.content[0] {
        MessageContent::Leaf(mainframe_types::content::LeafContent::Text { text, .. }) => text,
        other => panic!("expected a text block, got {other:?}"),
    }
}
struct RemoveDirOnDrop(String);
impl Drop for RemoveDirOnDrop {
    fn drop(&mut self) {
        if let Err(error) = std::fs::remove_dir_all(&self.0) {
            tracing::warn!(%error, "best-effort operation failed");
        }
    }
}

#[tokio::test]
async fn stored_session_file_path_wins_over_the_derived_path_when_both_exist() {
    let dir = tempfile::tempdir().unwrap();
    let stored_path = dir.path().join("relocated.jsonl");
    std::fs::write(
        &stored_path,
        assistant_line("stored-1", "from the stored path", json!({})),
    )
    .unwrap();

    let session_id = format!("mf178-g2-{}-a", std::process::id());
    let project_path = format!("mf178-g2-project-{}-a", std::process::id());
    let derived = get_session_jsonl_path(&session_id, &project_path);
    std::fs::create_dir_all(&derived.project_dir).unwrap();
    std::fs::write(
        &derived.jsonl_path,
        assistant_line("derived-1", "from the derived path", json!({})),
    )
    .unwrap();
    let _cleanup = RemoveDirOnDrop(derived.project_dir.clone());

    let history = load_history(
        &session_id,
        &project_path,
        Some(stored_path.to_str().unwrap()),
    )
    .await
    .unwrap();

    assert_eq!(history.len(), 1);
    assert_eq!(assistant_text(&history[0]), "from the stored path");
}

#[tokio::test]
async fn falls_back_to_the_derived_path_when_the_stored_path_is_absent() {
    let dir = tempfile::tempdir().unwrap();
    let gone = dir.path().join("gone.jsonl");

    let session_id = format!("mf178-g2-{}-b", std::process::id());
    let project_path = format!("mf178-g2-project-{}-b", std::process::id());
    let derived = get_session_jsonl_path(&session_id, &project_path);
    std::fs::create_dir_all(&derived.project_dir).unwrap();
    std::fs::write(
        &derived.jsonl_path,
        assistant_line("derived-2", "from the derived path", json!({})),
    )
    .unwrap();
    let _cleanup = RemoveDirOnDrop(derived.project_dir.clone());

    let history = load_history(&session_id, &project_path, Some(gone.to_str().unwrap()))
        .await
        .unwrap();

    assert_eq!(history.len(), 1);
    assert_eq!(assistant_text(&history[0]), "from the derived path");
}

#[tokio::test]
async fn discovers_sidechain_files_next_to_the_resolved_stored_path_not_the_derived_directory() {
    let dir = tempfile::tempdir().unwrap();
    let session_id = format!("mf178-g2-{}-c", std::process::id());
    let stored_path = dir.path().join(format!("{session_id}.jsonl"));
    std::fs::write(
        &stored_path,
        assistant_line("primary-1", "primary message", json!({})),
    )
    .unwrap();
    let sidechain_path = dir.path().join("sidechain.jsonl");
    std::fs::write(
        &sidechain_path,
        assistant_line(
            "sidechain-1",
            "sidechain message",
            json!({ "sessionId": session_id }),
        ),
    )
    .unwrap();

    let project_path = format!("mf178-g2-project-{}-c-untouched", std::process::id());
    let discovered = discover_session_jsonl_files(
        &session_id,
        &project_path,
        Some(stored_path.to_str().unwrap()),
    )
    .await;
    assert_eq!(discovered.all_files.len(), 2);
    let history = load_history(
        &session_id,
        &project_path,
        Some(stored_path.to_str().unwrap()),
    )
    .await
    .unwrap();
    let texts: HashSet<&str> = history.iter().map(assistant_text).collect();
    assert_eq!(
        texts,
        HashSet::from(["primary message", "sidechain message"])
    );
}
#[tokio::test]
async fn snapshot_dir_loads_the_same_messages_as_the_canonical_path() {
    let line = serde_json::json!({
        "type": "assistant",
        "uuid": "a1",
        "timestamp": "2026-07-04T00:00:01Z",
        "message": { "content": [ { "type": "text", "text": "hi from history" } ] }
    })
    .to_string();
    let project_path = format!("mainframe-test-fork-history-{}", std::process::id());
    let canonical = get_session_jsonl_path("session-fork-1", &project_path);
    tokio::fs::create_dir_all(&canonical.project_dir)
        .await
        .unwrap();
    tokio::fs::write(&canonical.jsonl_path, format!("{line}\n"))
        .await
        .unwrap();
    let _cleanup = RemoveDirOnDrop(canonical.project_dir.clone());
    let snapshot_dir = tempfile::tempdir().unwrap();
    tokio::fs::write(
        snapshot_dir.path().join("session-fork-1.jsonl"),
        format!("{line}\n"),
    )
    .await
    .unwrap();

    let canonical_messages = load_history("session-fork-1", &project_path, None)
        .await
        .unwrap();
    let snapshot_messages =
        load_history_in_dir("session-fork-1", &snapshot_dir.path().to_string_lossy())
            .await
            .unwrap();

    assert!(!canonical_messages.is_empty());
    assert_eq!(canonical_messages, snapshot_messages);
}

// ── cold-load profiling (history snapshot cache design, not run in CI) ──────
