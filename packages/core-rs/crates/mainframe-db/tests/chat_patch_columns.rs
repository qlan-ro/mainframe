#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

//! `ChatsRepository::update` writes every `ChatPatch` field to its column,
//! an explicit null clears the nullable ones, and stored skill files read back.

use mainframe_db::{ChatsRepository, DatabaseManager};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::context::SkillFileEntry;
use serde_json::{Value, json};

use crate::support::{memory_db, new_chat};

fn setup() -> (DatabaseManager, String) {
    let (db, p) = memory_db();
    let id = db.chats.create(&new_chat(&p)).unwrap().id;
    (db, id)
}

fn update(chats: &ChatsRepository, id: &str, patch: &Value) {
    let patch: ChatPatch = serde_json::from_value(patch.clone()).unwrap();
    chats.update(id, &patch).unwrap();
}

#[test]
fn every_patch_field_round_trips_through_its_column() {
    let (db, id) = setup();
    let chats = &db.chats;
    // Every `ChatPatch` key except the daemon-internal
    // `vendorSessionEphemeral`, which the wire `Chat` never carries.
    let patch = json!({
        "adapterId": "codex", "model": "gpt", "claudeSessionId": "sess-1",
        "sessionFilePath": "/s.jsonl", "status": "archived", "totalCost": 1.5,
        "totalTokensInput": 10, "totalTokensOutput": 20,
        "lastContextTokensInput": 30, "lastContextTotalTokens": 40,
        "lastContextMaxTokens": 50, "title": "Title",
        "permissionMode": "acceptEdits", "worktreePath": "/wt", "branchName": "b",
        "mentions": [{
            "id": "m1", "kind": "file", "source": "user", "name": "a.rs",
            "path": "/a.rs", "timestamp": "2026-11-01T00:00:00.000Z"
        }],
        "processState": "working",
        "createdAt": "2026-11-01T00:00:00.000Z", "updatedAt": "2026-11-02T00:00:00.000Z",
        "pinned": true, "planMode": true, "transcriptMissing": true,
        "contextLostAt": "2026-11-03T00:00:00.000Z",
        "effort": "high", "fast": true, "ultracode": false, "adaptiveThinking": true
    });
    update(chats, &id, &patch);
    update(chats, &id, &json!({ "vendorSessionEphemeral": true }));

    let stored = chats.get(&id).unwrap().unwrap();
    assert!(stored.vendor_session_ephemeral);
    let wire = serde_json::to_value(stored).unwrap();
    for (key, expected) in patch.as_object().unwrap() {
        assert_eq!(wire.get(key), Some(expected), "{key}");
    }
}

#[test]
fn explicit_nulls_clear_the_nullable_columns() {
    let (db, id) = setup();
    let chats = &db.chats;
    update(
        chats,
        &id,
        &json!({
            "worktreePath": "/wt", "branchName": "b", "processState": "working",
            "effort": "high", "fast": true, "ultracode": true, "adaptiveThinking": true
        }),
    );
    update(
        chats,
        &id,
        &json!({
            "worktreePath": null, "branchName": null, "processState": null,
            "effort": null, "fast": null, "ultracode": null, "adaptiveThinking": null
        }),
    );

    let chat = chats.get(&id).unwrap().unwrap();
    assert_eq!(chat.worktree_path, None);
    assert_eq!(chat.branch_name, None);
    assert_eq!(chat.process_state, Some(None));
    assert_eq!(chat.tuning.effort, None);
    assert_eq!(chat.tuning.fast, Some(None));
    assert_eq!(chat.tuning.ultracode, Some(None));
    assert_eq!(chat.tuning.adaptive_thinking, Some(None));
}

#[test]
fn skill_files_of_either_stored_shape_read_back_with_names_from_their_paths() {
    let (db, id) = setup();
    // Older rows store bare paths; newer ones store objects whose
    // `displayName` is ignored on read.
    db.connection()
        .execute(
            "UPDATE chats SET skill_files = ?1 WHERE id = ?2",
            rusqlite::params![
                r#"["/skills/deploy/SKILL.md", {"path": "/skills/notes.md", "displayName": "stale"}, "SKILL.md", {"name": "no path"}]"#,
                id
            ],
        )
        .unwrap();
    let entry = |path: &str, display_name: &str| SkillFileEntry {
        path: path.to_string(),
        display_name: display_name.to_string(),
    };
    assert_eq!(
        db.chats.get_skill_files(&id).unwrap(),
        vec![
            entry("/skills/deploy/SKILL.md", "deploy"),
            entry("/skills/notes.md", "notes.md"),
            entry("SKILL.md", "SKILL.md"),
            entry("", ""),
        ]
    );
}

#[test]
fn the_calls_waiting_for_permission_are_kept_per_chat_until_none_waits() {
    let (db, id) = setup();
    assert!(db.chats.asked_calls(&id).unwrap().is_empty());

    let asked = ["first".to_owned(), "second".to_owned()];
    db.chats.set_asked_calls(&id, &asked).unwrap();
    assert_eq!(db.chats.asked_calls(&id).unwrap(), asked);
    assert!(db.chats.asked_calls("another").unwrap().is_empty());

    db.chats.set_asked_calls(&id, &[]).unwrap();
    assert!(db.chats.asked_calls(&id).unwrap().is_empty());
}
