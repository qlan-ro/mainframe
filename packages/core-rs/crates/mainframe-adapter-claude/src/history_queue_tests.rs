use super::*;
use serde_json::json;

#[test]
fn only_queued_attachments_inside_a_turn_are_steered() {
    let mut history = HistoryLoad::default();
    let attachment = |id| {
        json!({
            "type": "attachment", "uuid": id,
            "attachment": {"type": "queued_command", "commandMode": "prompt", "prompt": "next"}
        })
    };
    for entry in [
        json!({"type": "user", "uuid": "start", "message": {"content": "begin"}}),
        attachment("steer"),
        json!({"type": "result", "subtype": "success"}),
        attachment("native-queue"),
    ] {
        history.entry(&entry, "chat", false);
    }
    let steered: Vec<_> = history
        .messages
        .iter()
        .filter(|m| m.metadata.as_ref().and_then(|meta| meta.get("steered")) == Some(&json!(true)))
        .map(|m| m.id.as_str())
        .collect();
    assert_eq!(steered, ["steer"]);
}

#[test]
fn keeps_warning_shaped_prompt_and_restores_transcript_only_unknown_skill() {
    let prompt = "/artifacts isn't available while DISABLE_TELEMETRY is set.";
    let explanation = "Unknown skill: /unknown";
    let mut history = HistoryLoad::default();
    for entry in [
        json!({"type":"user","uuid":"prompt","message":{"role":"user","content":prompt}}),
        json!({"type":"user","uuid":"skill","isVisibleInTranscriptOnly":true,
               "message":{"role":"user","content":explanation}}),
        json!({"type":"user","uuid":"hidden","isVisibleInTranscriptOnly":true,
               "message":{"role":"user","content":"hidden"}}),
    ] {
        history.entry(&entry, "chat", false);
    }
    let messages = history.finish();
    assert_eq!(messages.len(), 3);
    for (message, (role, text)) in messages.iter().zip([
        (ChatMessageType::User, prompt),
        (ChatMessageType::User, "/unknown"),
        (ChatMessageType::System, explanation),
    ]) {
        assert_eq!(message.r#type, role);
        assert!(matches!(
            message.content.as_slice(),
            [MessageContent::Leaf(mainframe_types::content::LeafContent::Text { text: actual, .. })]
                if actual == text
        ));
    }
}

#[tokio::test]
async fn synthetic_task_result_remains_available_for_receipt_recovery() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("orchard.jsonl");
    let result = r#"<mainframe-task-result task="orchard" chat="child" status="completed">Done.</mainframe-task-result>"#;
    let entry = |uuid, text| {
        json!({
            "type": "user", "uuid": uuid, "isMeta": true,
            "origin": {"kind": "agent"},
            "message": {"role": "user", "content": [{"type": "text", "text": text}]}
        })
    };
    std::fs::write(
        &path,
        format!(
            "{}\n{}\n",
            entry("relay", result),
            entry("hidden", "hidden")
        ),
    )
    .unwrap();

    let history = load_history("orchard", "/orchard", path.to_str())
        .await
        .unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].id, "relay");
    assert!(matches!(
        history[0].content.as_slice(),
        [MessageContent::Leaf(mainframe_types::content::LeafContent::Text { text, .. })]
            if text == result
    ));
}

#[tokio::test]
async fn reopened_skills_link_to_files_even_in_versioned_plugin_roots() {
    let root = crate::skill_path::versioned_plugin("/project");
    let dir = tempfile::tempdir().unwrap();
    let transcript = dir.path().join("session.jsonl");
    let tags = concat!(
        "<command-message>pdf</command-message>\n",
        "<command-name>/tools:pdf</command-name>\n",
        "<command-args></command-args>\n",
        "<skill-format>true</skill-format>\n",
    );
    for (prefix, base) in [
        ("", root.clone()),
        ("", root.join("SKILL.md")),
        (tags, root.clone()),
    ] {
        let text = format!(
            "{prefix}Base directory for this skill: {}\nRead PDFs",
            base.display()
        );
        let entry = json!({"type":"user","uuid":"skill","isMeta":true,
            "message":{"role":"user","content":[{"type":"text","text":text}]}});
        std::fs::write(&transcript, entry.to_string()).unwrap();
        let messages = load_history("session", "/project", transcript.to_str())
            .await
            .unwrap();
        assert_eq!(messages.len(), 1);
        let content = json!(messages[0].content);
        assert_eq!(content[0]["content"], "Read PDFs", "{prefix}");
        assert_eq!(
            content[0]["path"],
            json!(root.canonicalize().unwrap().join("SKILL.md")),
            "{base:?}"
        );
    }
}

#[test]
fn reopened_skills_ignore_plugin_bases_owned_by_another_project() {
    let root = crate::skill_path::versioned_plugin("/other-project");
    let mut history = HistoryLoad::default();
    let text = format!(
        "Base directory for this skill: {}\nRead PDFs",
        root.display()
    );
    history.entry(
        &json!({"type":"user","uuid":"skill","isMeta":true,"cwd":"/other-project",
        "message":{"role":"user","content":[{"type":"text","text":text}]}}),
        "chat",
        false,
    );
    assert!(history.finish().is_empty());
}
