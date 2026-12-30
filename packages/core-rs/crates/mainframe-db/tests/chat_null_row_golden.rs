#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

//! Byte-level pin of a sparse `chats` row as read back and serialized. The
//! expected string was captured from the pre-refactor row mapper, plus the
//! `tags` array every repository now fills in. A second row holds a different
//! value in every column, so a read from the wrong position shows.

use std::rc::Rc;

use mainframe_db::ChatsRepository;
use mainframe_db::schema::initialize_schema;
use rusqlite::Connection;

#[test]
fn row_with_every_nullable_column_null_serializes_like_before() {
    let conn = Connection::open_in_memory().unwrap();
    initialize_schema(&conn).unwrap();
    conn.execute(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at) \
         VALUES ('proj_golden', 'golden', '/tmp/golden', '2026-10-01T10:00:00.000Z', '2026-10-01T10:00:00.000Z')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at) \
         VALUES ('chat_golden', 'claude', 'proj_golden', 'active', '2026-10-01T10:00:00.000Z', '2026-10-01T11:00:00.000Z')",
        [],
    )
    .unwrap();
    let nullable: Vec<String> = conn
        .prepare("SELECT name FROM pragma_table_info('chats') WHERE \"notnull\" = 0 AND pk = 0")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    // The four counters are schema-nullable but carry `DEFAULT 0` and are read
    // as required numbers, so a NULL there is a corrupt row, not a sparse one.
    const COUNTERS: [&str; 4] = [
        "total_cost",
        "total_tokens_input",
        "total_tokens_output",
        "last_context_tokens_input",
    ];
    for column in nullable.iter().filter(|c| !COUNTERS.contains(&c.as_str())) {
        conn.execute(&format!("UPDATE chats SET \"{column}\" = NULL"), [])
            .unwrap();
    }
    let chats = ChatsRepository::new(Rc::new(conn));
    let chat = chats.get("chat_golden").unwrap().unwrap();
    assert_eq!(serde_json::to_string(&chat).unwrap(), EXPECTED);
}

const EXPECTED: &str = r#"{"id":"chat_golden","adapterId":"claude","projectId":"proj_golden","planMode":false,"status":"active","createdAt":"2026-10-01T10:00:00.000Z","updatedAt":"2026-10-01T11:00:00.000Z","totalCost":0.0,"totalTokensInput":0,"totalTokensOutput":0,"lastContextTokensInput":0,"mentions":[],"modifiedFiles":[],"processState":null,"transcriptMissing":false,"pinned":false,"fast":null,"ultracode":null,"adaptiveThinking":null,"detectedPrs":[],"tags":[],"temporary":false,"noProject":false,"parentChatId":null}"#;

/// Stored column, its value, and the wire field that shows it.
const FULL_ROW: &[(&str, &str, &str, &str)] = &[
    ("title", "'T'", "title", r#""T""#),
    (
        "claude_session_id",
        "'sess'",
        "claudeSessionId",
        r#""sess""#,
    ),
    (
        "session_file_path",
        "'/s.jsonl'",
        "sessionFilePath",
        r#""/s.jsonl""#,
    ),
    ("model", "'mod'", "model", r#""mod""#),
    (
        "permission_mode",
        "'acceptEdits'",
        "permissionMode",
        r#""acceptEdits""#,
    ),
    ("plan_mode", "1", "planMode", "true"),
    ("total_cost", "1.5", "totalCost", "1.5"),
    ("total_tokens_input", "11", "totalTokensInput", "11"),
    ("total_tokens_output", "12", "totalTokensOutput", "12"),
    (
        "last_context_tokens_input",
        "13",
        "lastContextTokensInput",
        "13",
    ),
    (
        "last_context_total_tokens",
        "14",
        "lastContextTotalTokens",
        "14",
    ),
    (
        "last_context_max_tokens",
        "15",
        "lastContextMaxTokens",
        "15",
    ),
    (
        "modified_files",
        r#"'["/m.rs"]'"#,
        "modifiedFiles",
        r#"["/m.rs"]"#,
    ),
    ("worktree_path", "'/wt'", "worktreePath", r#""/wt""#),
    ("branch_name", "'branch'", "branchName", r#""branch""#),
    ("base_branch", "'base'", "baseBranch", r#""base""#),
    ("process_state", "'idle'", "processState", r#""idle""#),
    ("failed_at", "'then'", "failedAt", r#""then""#),
    ("failure_reason", "'why'", "failureReason", r#""why""#),
    (
        "stopped_by",
        r#"'{"by":"restart","at":5}'"#,
        "stoppedBy",
        r#"{"at":5,"by":"restart"}"#,
    ),
    (
        "decided_alone",
        r#"'[{"id":"r-0","question":"Which?","at":5}]'"#,
        "decidedAlone",
        r#"[{"answers":[],"at":5,"id":"r-0","options":[],"question":"Which?"}]"#,
    ),
    ("last_answer", "'done'", "lastAnswer", r#""done""#),
    ("outcome", "'Now 286 kB.'", "outcome", r#""Now 286 kB.""#),
    ("transcript_missing", "1", "transcriptMissing", "true"),
    ("pinned", "1", "pinned", "true"),
    ("effort", "'high'", "effort", r#""high""#),
    ("fast", "1", "fast", "true"),
    ("ultracode", "0", "ultracode", "false"),
    ("adaptive_thinking", "1", "adaptiveThinking", "true"),
    ("automation_run_id", "'run'", "automationRunId", r#""run""#),
    ("imported_at", "'then'", "importedAt", r#""then""#),
    ("context_lost_at", "'lost'", "contextLostAt", r#""lost""#),
    ("scratch_path", "'/scratch'", "scratchPath", r#""/scratch""#),
    ("parent_chat_id", "'parent'", "parentChatId", r#""parent""#),
    (
        "created_by_chat_id",
        "'maker'",
        "createdByChatId",
        r#""maker""#,
    ),
];

#[test]
fn every_column_reads_into_its_own_field() {
    let (db, project) = crate::support::memory_db();
    let ids = ["full", "side", "parent", "maker"].map(|name| {
        let chat = db.chats.create(&crate::support::new_chat(&project));
        (chat.unwrap().id, name)
    });
    let run = |sql: &str| db.connection().execute(sql, []).unwrap();
    run("PRAGMA foreign_keys = OFF");
    for (id, name) in &ids {
        run(&format!("UPDATE chats SET id = '{name}' WHERE id = '{id}'"));
    }
    for (column, value, ..) in FULL_ROW {
        run(&format!(
            "UPDATE chats SET {column} = {value} WHERE id = 'full'"
        ));
    }
    run("UPDATE chats SET temporary = 1, parent_chat_id = 'full' WHERE id = 'side'");
    let wire = serde_json::to_value(db.chats.get("full").unwrap().unwrap()).unwrap();
    for (column, _, field, expected) in FULL_ROW {
        let expected: serde_json::Value = serde_json::from_str(expected).unwrap();
        assert_eq!(wire[field], expected, "{column}");
    }
    assert_eq!(wire["sideChatId"], "side");
    let listed = db.chats.list_all().unwrap();
    let listed = listed.into_iter().find(|chat| chat.id == "full");
    assert_eq!(serde_json::to_value(listed.unwrap()).unwrap(), wire);
}
