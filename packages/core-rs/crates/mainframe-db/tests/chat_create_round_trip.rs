//! `create` and `create_fork` return the row exactly as a later `get` reads
//! it, so the `chat.created` payload a client receives carries the same keys
//! as every `chat.updated` for that row.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::collections::BTreeSet;

use mainframe_db::{ChatListFilters, DatabaseManager, ForkInsert, PendingFork};
use mainframe_types::adapter::{EffortLevel, ForkSource};
use mainframe_types::chat::{Chat, ChatStatus, NO_PROJECT_ID, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings::ExecutionMode;

use crate::support::{memory_db, new_chat};

/// Asserts the `chat.created` and `chat.updated` payloads for `created` both
/// carry exactly `BASE_KEYS` plus `extra`.
fn assert_event_keys(created: Chat, reread: Chat, extra: &[&str]) {
    let chat_keys = |event: &DaemonEvent| -> BTreeSet<String> {
        let value = serde_json::to_value(event).unwrap();
        value["chat"].as_object().unwrap().keys().cloned().collect()
    };
    let expected: BTreeSet<String> = BASE_KEYS
        .iter()
        .chain(extra)
        .map(|k| (*k).to_string())
        .collect();
    let created = DaemonEvent::ChatCreated {
        chat: created,
        source: None,
    };
    let updated = DaemonEvent::ChatUpdated {
        chat: reread,
        reason: None,
    };
    assert_eq!(chat_keys(&created), expected, "chat.created");
    assert_eq!(chat_keys(&updated), expected, "chat.updated");
}

/// Keys every persisted chat carries before any optional column is set.
const BASE_KEYS: &[&str] = &[
    "id",
    "adapterId",
    "projectId",
    "planMode",
    "status",
    "createdAt",
    "updatedAt",
    "totalCost",
    "totalTokensInput",
    "totalTokensOutput",
    "lastContextTokensInput",
    "mentions",
    "modifiedFiles",
    "processState",
    "transcriptMissing",
    "pinned",
    "fast",
    "ultracode",
    "adaptiveThinking",
    "detectedPrs",
    "tags",
    "temporary",
    "noProject",
    "parentChatId",
];

#[test]
fn create_returns_the_row_exactly_as_get_reads_it() {
    let (db, project_id) = memory_db();
    let created = db.chats.create(&new_chat(&project_id)).unwrap();
    let fetched = db.chats.get(&created.id).unwrap().unwrap();
    assert_eq!(created, fetched);

    // Stated values for the fields `create` used to seed as absent.
    assert_eq!(created.mentions, Some(vec![]));
    assert_eq!(created.modified_files, Some(vec![]));
    assert_eq!(created.detected_prs, Some(vec![]));
    assert_eq!(created.process_state, Some(None));
    assert_eq!(created.transcript_missing, Some(false));
    assert_eq!(created.pinned, Some(false));
    assert_eq!(created.tuning.fast, Some(None));
    assert_eq!(created.tuning.ultracode, Some(None));
    assert_eq!(created.tuning.adaptive_thinking, Some(None));
    assert_eq!(created.parent_chat_id, Some(None));
    assert_eq!(created.tags, Some(vec![]));
    assert_eq!(db.chats.get_pending_fork(&created.id).unwrap(), None);
    assert_event_keys(created, fetched, &[]);

    let scratch = db
        .chats
        .create(&NewChat {
            scratch_root: Some("/data/scratch".to_string()),
            model: Some("claude-sonnet".to_string()),
            permission_mode: Some("acceptEdits".to_string()),
            ..new_chat(NO_PROJECT_ID)
        })
        .unwrap();
    assert_eq!(scratch, db.chats.get(&scratch.id).unwrap().unwrap());
    assert!(scratch.no_project);
    let expected = format!("/data/scratch/{}", scratch.id);
    assert_eq!(scratch.scratch_path, Some(expected));
}

fn pending_fork() -> PendingFork {
    PendingFork {
        fork_source: ForkSource {
            source_session_id: "parent-session".to_string(),
            resume_path: Some("/tmp/fork-snapshots/n1/parent-session.jsonl".to_string()),
            last_turn_id: None,
        },
        snapshot_dir: "/tmp/fork-snapshots/n1".to_string(),
        provisional_title: "Parent (fork)".to_string(),
    }
}

/// A parent chat and a fork of it that sets every inheritable setting.
fn parent_and_fork(db: &DatabaseManager, project_id: &str) -> (Chat, Chat) {
    let parent = db.chats.create(&new_chat(project_id)).unwrap();
    let fork = db
        .chats
        .create_fork(&ForkInsert {
            parent_chat_id: &parent.id,
            project_id,
            adapter_id: "claude",
            model: Some("claude-opus"),
            permission_mode: Some(ExecutionMode::AcceptEdits),
            plan_mode: true,
            effort: Some(EffortLevel::High),
            fast: None,
            ultracode: Some(true),
            adaptive_thinking: Some(false),
            worktree_path: Some("/tmp/fork-worktree"),
            branch_name: Some("feature/fork"),
            base_branch: Some("release"),
            title: Some("Parent (fork)"),
            pending_fork: &pending_fork(),
            segments: None,
        })
        .unwrap();
    (parent, fork)
}

#[test]
fn create_fork_inherits_every_setting_and_reads_back_as_created() {
    let (db, project_id) = memory_db();
    let (parent, fork) = parent_and_fork(&db, &project_id);
    let fetched = db.chats.get(&fork.id).unwrap().unwrap();
    assert_eq!(fork, fetched);

    assert_eq!(fork.parent_chat_id, Some(Some(parent.id.clone())));
    assert_eq!(fork.project_id, project_id);
    assert_eq!(fork.model.as_deref(), Some("claude-opus"));
    assert_eq!(fork.permission_mode, Some(ExecutionMode::AcceptEdits));
    assert_eq!(fork.plan_mode, Some(true));
    assert_eq!(fork.tuning.effort, Some(Some(EffortLevel::High)));
    assert_eq!(fork.tuning.fast, Some(None));
    assert_eq!(fork.tuning.ultracode, Some(Some(true)));
    assert_eq!(fork.tuning.adaptive_thinking, Some(Some(false)));
    assert_eq!(fork.worktree_path.as_deref(), Some("/tmp/fork-worktree"));
    assert_eq!(fork.branch_name.as_deref(), Some("feature/fork"));
    assert_eq!(fork.base_branch.as_deref(), Some("release"));
    assert_eq!(fork.title.as_deref(), Some("Parent (fork)"));
    assert_eq!(fork.vendor_session_id, None);
    assert_eq!(fork.total_cost, 0.0);
    assert_eq!((fork.total_tokens_input, fork.total_tokens_output), (0, 0));
    assert_eq!(fork.pinned, Some(false));
    assert_eq!(fork.mentions, Some(vec![]));
    assert_eq!(fork.process_state, Some(None));
    assert_eq!(fork.transcript_missing, Some(false));
    assert_eq!(fork.tags, Some(vec![]));
    assert_eq!(fork.automation_run_id, None);
    let extra = [
        "title",
        "model",
        "permissionMode",
        "worktreePath",
        "branchName",
        "baseBranch",
        "effort",
    ];
    assert_event_keys(fork.clone(), fetched, &extra);
}

#[test]
fn a_fork_keeps_its_parent_link_through_listing_and_archive_and_clears_its_pending_fork() {
    let (db, project_id) = memory_db();
    let (parent, fork) = parent_and_fork(&db, &project_id);
    let listed = db.chats.list_filtered(&ChatListFilters::default()).unwrap();
    let parent_of = |id: &str| {
        listed
            .iter()
            .find(|c| c.id == id)
            .unwrap()
            .parent_chat_id
            .clone()
    };
    assert_eq!(
        parent_of(&fork.id),
        Some(Some(parent.id.clone())),
        "listed fork"
    );
    assert_eq!(parent_of(&parent.id), Some(None), "listed parent");

    for status in [ChatStatus::Archived, ChatStatus::Active] {
        let patch = ChatPatch {
            status: Some(status),
            ..Default::default()
        };
        db.chats.update(&fork.id, &patch).unwrap();
        let row = db.chats.get(&fork.id).unwrap().unwrap();
        assert_eq!(row.status, status);
        assert_eq!(
            row.parent_chat_id,
            Some(Some(parent.id.clone())),
            "{status:?}"
        );
    }

    assert_eq!(
        db.chats.get_pending_fork(&fork.id).unwrap(),
        Some(pending_fork())
    );
    db.chats.clear_pending_fork(&fork.id).unwrap();
    assert_eq!(db.chats.get_pending_fork(&fork.id).unwrap(), None);
}
