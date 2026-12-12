//! `ChatsRepository::find_or_create_side_chat` and the `sideChatId` projection.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::ChatListFilters;
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::settings::ExecutionMode;

use crate::support::{memory_db, new_chat};

#[test]
fn a_side_chat_seeds_only_the_parent_settings_and_is_found_again() {
    let (db, p) = memory_db();
    let parent = db.chats.create(&new_chat(&p)).unwrap();
    let patch = ChatPatch {
        model: Some("claude-opus".to_string()),
        permission_mode: Some(ExecutionMode::AcceptEdits),
        worktree_path: Some(Some("/tmp/wt".to_string())),
        branch_name: Some(Some("feature/x".to_string())),
        base_branch: Some(Some("main".to_string())),
        plan_mode: Some(true),
        title: Some("Parent title".to_string()),
        pinned: Some(true),
        ..Default::default()
    };
    db.chats.update(&parent.id, &patch).unwrap();
    let parent = db.chats.get(&parent.id).unwrap().unwrap();

    let (side, created) = db.chats.find_or_create_side_chat(&parent).unwrap();
    assert!(created);
    assert_eq!(side.project_id, parent.project_id);
    assert_eq!(side.adapter_id, parent.adapter_id);
    assert_eq!(side.model, parent.model);
    assert_eq!(side.permission_mode, parent.permission_mode);
    assert_eq!(side.plan_mode, Some(true));
    assert_eq!(side.worktree_path, parent.worktree_path);
    assert_eq!(side.branch_name, parent.branch_name);
    assert_eq!(side.base_branch.as_deref(), Some("main"));
    assert_eq!(side.scratch_path, parent.scratch_path);
    assert_eq!(side.parent_chat_id, Some(Some(parent.id.clone())));
    assert!(side.temporary);
    // No title, no pin, no tags, zero counters.
    assert_eq!(side.title, None);
    assert_eq!(side.pinned, Some(false));
    assert_eq!(side.total_cost, 0.0);
    assert_eq!((side.total_tokens_input, side.total_tokens_output), (0, 0));
    assert_eq!(side.tags, Some(vec![]));

    let (again, created_again) = db.chats.find_or_create_side_chat(&parent).unwrap();
    assert!(!created_again);
    assert_eq!(again.id, side.id);
    assert_eq!(again.tags, Some(vec![]));
}

#[test]
fn a_side_chat_shows_on_its_parent_stays_out_of_listings_and_is_unique() {
    let (db, p) = memory_db();
    let parent = db.chats.create(&new_chat(&p)).unwrap();
    assert_eq!(parent.side_chat_id, None);
    let (side, _) = db.chats.find_or_create_side_chat(&parent).unwrap();
    assert_eq!(side.side_chat_id, None, "the side chat has no side chat");

    let via_get = db.chats.get(&parent.id).unwrap().unwrap();
    assert_eq!(via_get.side_chat_id, Some(side.id.clone()), "get");
    let via_list = db.chats.list(&p).unwrap();
    let row = via_list.iter().find(|c| c.id == parent.id).unwrap();
    assert_eq!(row.side_chat_id, Some(side.id.clone()), "list");
    for include_temporary in [false, true] {
        let filters = ChatListFilters {
            project_id: Some(p.clone()),
            include_temporary,
            ..Default::default()
        };
        let listed = db.chats.list_filtered(&filters).unwrap();
        let row = listed.iter().find(|c| c.id == parent.id).unwrap();
        assert_eq!(
            row.side_chat_id,
            Some(side.id.clone()),
            "{include_temporary}"
        );
        assert!(
            !listed.iter().any(|c| c.id == side.id),
            "{include_temporary}"
        );
    }

    // Bypasses find_or_create's own dedupe to reach the migration 30 unique index.
    let result = db.connection().execute(
        "INSERT INTO chats (id, adapter_id, project_id, parent_chat_id, temporary, status, created_at, updated_at) \
         VALUES ('side-2', 'claude', ?, ?, 1, 'active', 'now', 'now')",
        [&p, &parent.id],
    );
    assert!(result.is_err());
}
