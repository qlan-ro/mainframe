#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]
use mainframe_db::{DatabaseManager, DbError, ForkInsert, PendingFork};
use mainframe_types::adapter::ForkSource;
use mainframe_types::chat::Chat;

use crate::support::{memory_db, new_chat};

const CORRUPT_READBACK: &str = "CREATE TRIGGER t AFTER INSERT ON chat_segments BEGIN UPDATE chats SET total_cost='invalid' WHERE id=NEW.chat_id; END;";
const REJECT_SEED: &str = "CREATE TRIGGER t BEFORE INSERT ON chat_segments BEGIN SELECT RAISE(ABORT, 'seed rejected'); END;";

fn fork(db: &DatabaseManager, parent: &Chat) -> Result<Chat, DbError> {
    let pending = PendingFork {
        fork_source: ForkSource {
            source_session_id: "parent".into(),
            resume_path: None,
            last_turn_id: None,
        },
        snapshot_dir: "/tmp/fork".into(),
        provisional_title: "Fork".into(),
    };
    db.chats.create_fork(&ForkInsert {
        parent_chat_id: &parent.id,
        project_id: &parent.project_id,
        adapter_id: "claude",
        model: None,
        permission_mode: None,
        plan_mode: false,
        effort: None,
        fast: None,
        ultracode: None,
        adaptive_thinking: None,
        worktree_path: None,
        branch_name: None,
        base_branch: None,
        title: None,
        pending_fork: &pending,
        segments: None,
    })
}

type Insert = fn(&DatabaseManager, &Chat) -> Result<Chat, DbError>;

#[test]
fn a_failed_insert_leaves_no_chat_or_segment_rows_and_keeps_the_parent() {
    let cases: [(&str, &str, Insert); 4] = [
        ("create readback", CORRUPT_READBACK, |db, parent| {
            db.chats.create(&new_chat(&parent.project_id))
        }),
        ("create seed", REJECT_SEED, |db, parent| {
            db.chats.create(&new_chat(&parent.project_id))
        }),
        ("fork readback", CORRUPT_READBACK, fork),
        ("side chat readback", CORRUPT_READBACK, |db, parent| {
            db.chats
                .find_or_create_side_chat(parent)
                .map(|(chat, _)| chat)
        }),
    ];
    for (name, trigger, insert) in cases {
        let (db, p) = memory_db();
        let parent = db.chats.create(&new_chat(&p)).unwrap();
        db.connection().execute_batch(trigger).unwrap();

        assert!(insert(&db, &parent).is_err(), "{name}");

        assert_eq!(db.chats.get(&parent.id).unwrap().unwrap(), parent, "{name}");
        for table in ["chats", "chat_segments", "chat_native_sessions"] {
            let count: i64 = db
                .connection()
                .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(count, 1, "{name}: {table}");
        }
    }
}
