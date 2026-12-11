use super::*;

#[test]
fn clear_session_opens_a_context_reset_and_keeps_dedupe() {
    let (_dir, db, pid) = open();
    let chat = chat_on(&db, &pid, "claude");
    let patch = ChatPatch {
        vendor_session_id: Some("old".to_string()),
        session_file_path: Some("/t/old.jsonl".to_string()),
        transcript_missing: Some(true),
        ..Default::default()
    };
    db.chats.update(&chat.id, &patch).unwrap();
    db.chats.clear_session(&chat.id).unwrap();
    let row = db.chats.get(&chat.id).unwrap().unwrap();
    assert_eq!(row.vendor_session_id, None);
    assert_eq!(row.session_file_path, None);
    assert_eq!(row.transcript_missing, Some(false));
    let layout = db.segments.layout(&chat.id).unwrap();
    assert_eq!(layout.segments.len(), 2);
    assert_eq!(layout.active().unwrap().kind, SegmentKind::ContextReset);
    // A session the chat used earlier still counts as imported.
    assert_eq!(
        db.chats.get_imported_session_ids(&pid).unwrap(),
        vec!["old".to_string()]
    );
    assert_eq!(
        db.chats
            .find_by_external_session_id("old", &pid)
            .unwrap()
            .unwrap()
            .id,
        chat.id
    );
    // A second clear on a segment that never ran reuses it.
    db.chats.clear_session(&chat.id).unwrap();
    assert_eq!(db.segments.layout(&chat.id).unwrap().segments.len(), 2);
}

#[test]
fn mark_context_lost_clears_the_resume_target_in_place() {
    let (_dir, db, pid) = open();
    let chat = chat_on(&db, &pid, "claude");
    let patch = ChatPatch {
        vendor_session_id: Some("eph".to_string()),
        session_file_path: Some("/t/eph.jsonl".to_string()),
        vendor_session_ephemeral: Some(true),
        ..Default::default()
    };
    db.chats.update(&chat.id, &patch).unwrap();
    db.chats
        .mark_context_lost(&chat.id, "2026-01-01T00:00:00Z")
        .unwrap();
    let row = db.chats.get(&chat.id).unwrap().unwrap();
    assert_eq!(row.context_lost_at.as_deref(), Some("2026-01-01T00:00:00Z"));
    assert_eq!(row.vendor_session_id, None);
    assert_eq!(row.session_file_path, None);
    assert!(!row.vendor_session_ephemeral);
    assert_eq!(db.segments.layout(&chat.id).unwrap().segments.len(), 1);
}
