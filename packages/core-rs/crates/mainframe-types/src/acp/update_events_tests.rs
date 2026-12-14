use serde_json::json;

use super::super::content::ContentBlock;
use super::super::update::SessionUpdate;
use super::*;

fn roundtrip(wire: serde_json::Value) -> SessionUpdate {
    let update: SessionUpdate = serde_json::from_value(wire.clone()).unwrap();
    assert_eq!(serde_json::to_value(&update).unwrap(), wire);
    update
}

#[test]
fn compaction_update_keeps_patch_fields_apart() {
    let cases = [
        (
            "status only",
            json!({"sessionUpdate": "compaction_update", "compactionId": "cmp_1", "status": "in_progress"}),
        ),
        (
            "null clears",
            json!({"sessionUpdate": "compaction_update", "compactionId": "cmp_1", "status": null, "summary": null, "error": null, "_meta": null}),
        ),
        (
            "terminal with error",
            json!({"sessionUpdate": "compaction_update", "compactionId": "cmp_1", "status": "failed", "error": "Out of context"}),
        ),
        (
            "custom status",
            json!({"sessionUpdate": "compaction_update", "compactionId": "cmp_1", "status": "_vendor.paused"}),
        ),
        (
            "id only",
            json!({"sessionUpdate": "compaction_update", "compactionId": "cmp_1"}),
        ),
    ];
    for (name, wire) in cases {
        assert!(
            matches!(roundtrip(wire), SessionUpdate::CompactionUpdate(_)),
            "{name}"
        );
    }
}

#[test]
fn an_unknown_status_survives_as_other() {
    let SessionUpdate::CompactionUpdate(update) = roundtrip(
        json!({"sessionUpdate": "compaction_update", "compactionId": "c", "status": "paused"}),
    ) else {
        panic!("compaction update");
    };
    assert_eq!(
        update.status,
        Some(Some(CompactionStatus::Other("paused".into())))
    );
}

#[test]
fn summary_chunk_and_notice_roundtrip() {
    let chunk = roundtrip(json!({
        "sessionUpdate": "compaction_summary_chunk",
        "compactionId": "cmp_1",
        "content": {"type": "text", "text": "## Retained"}
    }));
    let SessionUpdate::CompactionSummaryChunk(chunk) = chunk else {
        panic!("summary chunk");
    };
    assert_eq!(
        chunk.content,
        ContentBlock::Text {
            text: "## Retained".into(),
            meta: None
        }
    );
    let notice = Notice::new(NoticeSeverity::Warning, "MCP server unavailable")
        .with_description("Continuing without it.");
    assert_eq!(
        serde_json::to_value(SessionUpdate::Notice(notice)).unwrap(),
        json!({
            "sessionUpdate": "notice",
            "severity": "warning",
            "title": "MCP server unavailable",
            "description": "Continuing without it."
        })
    );
    roundtrip(json!({"sessionUpdate": "notice", "severity": "_vendor.debug", "title": "t"}));
}
