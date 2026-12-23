use super::*;

#[test]
fn migration_repairs_old_forks_that_pinned_multiple_segments() {
    let (dir, db, pid) = open();
    let (parent, layout, legacy) = legacy_parent(&db, &pid);
    let fork = fork_of(&db, &parent, Some(&legacy));
    set_session(&db, &fork.id, "fork-session");
    db.connection()
        .pragma_update(None, "user_version", 41)
        .unwrap();
    drop(db);
    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();
    let repaired = db.segments.layout(&fork.id).unwrap();
    let earlier = &repaired.segments[0];
    let borrowed = repaired.native(&earlier.native_session_ref).unwrap();
    assert_eq!(
        borrowed.borrowed_from_chat_id.as_deref(),
        Some(parent.id.as_str())
    );
    assert_eq!(borrowed.native_session_id.as_deref(), Some("c-sess"));
    assert_eq!(earlier.end_bound_message_id.as_deref(), Some("c-a1"));
    assert_eq!(earlier.end_bound_at, layout.segments[0].closed_at);
    let active = repaired
        .native(&repaired.active().unwrap().native_session_ref)
        .unwrap();
    assert_eq!(active.native_session_id.as_deref(), Some("fork-session"));
    assert_eq!(active.borrowed_from_chat_id, None);
}

fn legacy_parent(db: &DatabaseManager, pid: &str) -> (Chat, SegmentLayout, ForkPlan) {
    let (parent, _) = claude_then_codex(db, pid);
    let mut resume = switch(db, &parent.id, "claude", "seg_return");
    let layout = db.segments.layout(&parent.id).unwrap();
    resume.open_segment.as_mut().unwrap().native =
        OpenNative::Existing(layout.segments[0].native_session_ref.clone());
    db.segments.commit_switch(&resume).unwrap();
    let layout = db.segments.layout(&parent.id).unwrap();
    let mut legacy = plan_for(&layout);
    legacy.segments[0].role = ForkSegmentRole::Pinned;
    legacy.segments[1].role = ForkSegmentRole::Borrowed {
        end_message_id: None,
        end_at: layout.segments[1].closed_at.clone(),
    };
    legacy.segments.push(ForkSegmentPlan {
        source_segment_id: "seg_return".into(),
        ordinal: 2,
        kind: SegmentKind::ProviderSwitch,
        role: ForkSegmentRole::Pinned,
    });
    (parent, layout, legacy)
}

#[test]
fn migration_repairs_the_parent_before_its_nested_fork() {
    let (dir, db, pid) = open();
    let (parent, _, mut legacy) = legacy_parent(&db, &pid);
    let fork = fork_of(&db, &parent, Some(&legacy));
    set_session(&db, &fork.id, "fork-session");
    let fork_layout = db.segments.layout(&fork.id).unwrap();
    for (planned, copied) in legacy.segments.iter_mut().zip(&fork_layout.segments) {
        planned.source_segment_id = copied.id.clone();
    }
    let nested = fork_of(&db, &fork, Some(&legacy));
    set_session(&db, &nested.id, "nested-session");
    db.connection()
        .pragma_update(None, "user_version", 41)
        .unwrap();
    drop(db);

    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();
    let repaired = db.segments.layout(&nested.id).unwrap();
    let earlier = &repaired.segments[0];
    let borrowed = repaired.native(&earlier.native_session_ref).unwrap();
    assert_eq!(
        borrowed.borrowed_from_chat_id.as_deref(),
        Some(parent.id.as_str())
    );
    assert_eq!(borrowed.native_session_id.as_deref(), Some("c-sess"));
    assert_eq!(earlier.end_bound_message_id.as_deref(), Some("c-a1"));
    let active = repaired.active().unwrap();
    let native = repaired.native(&active.native_session_ref).unwrap();
    assert_eq!(native.native_session_id.as_deref(), Some("nested-session"));
    assert_eq!(native.borrowed_from_chat_id, None);
}

#[test]
fn a_forks_first_codex_thread_replaces_its_placeholder_in_place() {
    let (_dir, db, pid) = open();
    let (parent, _) = claude_then_codex(&db, &pid);
    let ran = mainframe_db::SegmentResultDelta::default();
    db.segments.add_result(&parent.id, &ran).unwrap();
    let layout = db.segments.layout(&parent.id).unwrap();
    let fork = fork_of(&db, &parent, Some(&plan_for(&layout)));

    set_session(&db, &fork.id, "placeholder");
    set_session(&db, &fork.id, "thread");

    let copied = db.segments.layout(&fork.id).unwrap();
    assert_eq!(copied.segments.len(), 2, "no context reset");
    let active = copied.active().unwrap();
    let native = copied.native(&active.native_session_ref).unwrap();
    assert_eq!(native.native_session_id.as_deref(), Some("thread"));
}
