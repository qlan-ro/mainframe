use super::*;
use crate::fork_cut::JOINED_TURN_REASON;
use mainframe_adapter_api::FORK_CUT_NOT_FOUND_REASON;

/// Only `Own` is a bare `--resume`, so it must never carry the parent's id. The
/// transcript probe matters only beside a pinned fork: without one, the CLI is
/// the one to fail on an own id it cannot resume.
#[test]
fn a_spawn_resumes_its_own_id_or_the_pinned_snapshot() {
    let snapshot = "/snap/parent-session.jsonl";
    let source = |resume_path: Option<&str>| ForkSource {
        source_session_id: "parent-session".to_string(),
        resume_path: resume_path.map(str::to_string),
        last_turn_id: None,
    };
    let (pinned, unpinned) = (source(Some(snapshot)), source(None));
    let own = || ResumeTarget::Own("own-id".to_string());
    let fork = || ResumeTarget::Fork(snapshot.to_string());
    for (own_id, transcript, source, expected) in [
        (Some("own-id"), true, Some(&pinned), own()),
        (Some("own-id"), false, Some(&pinned), fork()),
        (Some("own-id"), true, None, own()),
        (Some("own-id"), false, None, own()),
        (None, true, Some(&pinned), fork()),
        (None, false, Some(&pinned), fork()),
        (None, false, Some(&unpinned), ResumeTarget::Fresh),
        (None, true, None, ResumeTarget::Fresh),
        (None, false, None, ResumeTarget::Fresh),
    ] {
        let target = resolve_resume(own_id, transcript, source);
        assert_eq!(target, expected, "{own_id:?} {transcript} {source:?}");
    }
}

/// Pins `transcript` and returns what the snapshot holds.
async fn pin(
    transcript: &str,
    cut: Option<&str>,
    subagent: Option<&str>,
) -> Result<String, ForkPinError> {
    let (project, dest) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let parent = project.path().join("parent-session.jsonl");
    std::fs::write(&parent, transcript).unwrap();
    let subagents = Path::new("parent-session").join("subagents");
    if let Some(subagent) = subagent {
        let dir = project.path().join(&subagents);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("agent-1.jsonl"), subagent).unwrap();
    }
    let pinned = pin_fork_point(ForkPinRequest {
        codex_home: None,
        source_session_id: "parent-session".to_string(),
        cwd: "/unused".to_string(),
        session_file_path: Some(parent.to_string_lossy().to_string()),
        dest_dir: dest.path().to_string_lossy().to_string(),
        cut: cut.map(|id| ForkCut {
            vendor_message_id: id.to_string(),
        }),
    })
    .await;
    assert_eq!(std::fs::read_to_string(&parent).unwrap(), transcript);
    let source = pinned?;
    assert_eq!(source.source_session_id, "parent-session");
    let copied = dest.path().join(subagents);
    assert_eq!(copied.exists(), subagent.is_some());
    if let Some(subagent) = subagent {
        let copied = std::fs::read_to_string(copied.join("agent-1.jsonl"));
        assert_eq!(copied.unwrap(), subagent);
    }
    Ok(std::fs::read_to_string(source.resume_path.unwrap()).unwrap())
}

#[tokio::test]
async fn a_snapshot_holds_the_settled_transcript_up_to_the_cut_message() {
    let user = |uuid: &str, fields: &str, content: &str| {
        format!(
            r#"{{"type":"user","uuid":"{uuid}"{fields},"message":{{"role":"user","content":{content}}}}}"#
        ) + "\n"
    };
    let first = user("u1", "", r#""first""#);
    let reply = r#"{"type":"assistant","uuid":"a1","message":{"role":"assistant","content":"one"}}"#
        .to_string() + "\n";
    let turn = first.clone() + &reply;
    let cut = user("u2", "", r#""second""#);
    let sidechain = user("u2", r#","isSidechain":true"#, r#""sub""#);
    let meta = user("u2", r#","isMeta":true"#, r#""caveat""#);
    let result = r#"{"type":"tool_result","tool_use_id":"t1","content":"ok"}"#;
    let results = user("u2", "", &format!("[{result}]"));
    let mixed = user(
        "u2",
        "",
        &format!(r#"[{result},{{"type":"text","text":"and"}}]"#),
    );
    let delivered = user(
        "u2",
        "",
        r#"[{"type":"text","text":"<mainframe-task-result task=\"t\" chat=\"c\" status=\"completed\">done</mainframe-task-result>"}]"#,
    );
    let queued = r#"{"type":"attachment","uuid":"u2","attachment":{"type":"queued_command","prompt":"second"}}"#;
    let summary = r#"{"type":"summary","summary":"t","leafUuid":"a1"}"#.to_string() + "\n";
    let side_reply = r#"{"type":"assistant","uuid":"side","isSidechain":true}"#.to_string() + "\n";
    let refused = |reason: &str| Err(ForkPinError::PointNotFound(reason.to_string()));
    let not_found = || refused(FORK_CUT_NOT_FOUND_REASON);
    let at = Some("u2");
    #[rustfmt::skip]
    let cases = [
        ("whole chat", turn.clone() + &cut, None, Ok(turn.clone() + &cut)),
        ("line still being written", turn.clone() + r#"{"type":"user", "partial"#, None, Ok(turn.clone())),
        ("from a message", turn.clone() + &cut + &reply, at, Ok(turn.clone())),
        ("after a sidechain line", turn.clone() + &sidechain + &cut, at, Ok(turn.clone() + &sidechain)),
        ("after a meta line", turn.clone() + &meta + &cut, at, Ok(turn.clone() + &meta)),
        ("after a tool result", turn.clone() + &results + &cut, at, Ok(turn.clone() + &results)),
        ("after an unreadable line", turn.clone() + "not json\n" + &cut, at, Ok(turn.clone() + "not json\n")),
        ("prompt with a tool result", turn.clone() + &mixed, at, Ok(turn.clone())),
        ("delivered task result", turn.clone() + &delivered, at, Ok(turn.clone())),
        ("answered task result", turn.clone() + &delivered + &reply, at, Ok(turn.clone())),
        ("prompt that joined a turn", turn.clone() + queued + "\n", at, refused(JOINED_TURN_REASON)),
        ("no such message", turn.clone(), at, not_found()),
        ("first prompt", turn.clone(), Some("u1"), not_found()),
        ("first prompt after a summary", summary + &first, Some("u1"), not_found()),
        ("first prompt after a sidechain reply", side_reply + &first, Some("u1"), not_found()),
    ];
    for (case, transcript, cut, expected) in cases {
        assert_eq!(pin(&transcript, cut, None).await, expected, "{case}");
        let with_subagents = pin(&transcript, cut, Some("{}\n")).await;
        assert_eq!(with_subagents, expected, "{case}, with sub-agents");
    }
}

#[tokio::test]
async fn pinning_a_missing_transcript_says_so() {
    let dest = tempfile::tempdir().unwrap();
    let pinned = pin_fork_point(ForkPinRequest {
        codex_home: None,
        source_session_id: "no-such-session".to_string(),
        cwd: "/nonexistent/project".to_string(),
        session_file_path: Some("/nonexistent/path.jsonl".to_string()),
        dest_dir: dest.path().to_string_lossy().to_string(),
        cut: None,
    });
    assert_eq!(pinned.await, Err(ForkPinError::TranscriptMissing));
}
