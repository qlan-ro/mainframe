//! Who opened a chat, also through the chats in between.

use mainframe_types::orchestration::OpenedBy;
use rusqlite::params;

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
    /// Deleted chats count too: an automation's own chats go long before the ones they opened.
    pub fn opened_by(&self, id: &str) -> Result<OpenedBy, DbError> {
        let sql = "WITH RECURSIVE line(id) AS (
                VALUES (?1)
                UNION
                SELECT c.created_by_chat_id FROM chats c JOIN line ON c.id = line.id
                    WHERE c.created_by_chat_id IS NOT NULL
                UNION
                SELECT q.home_chat_id FROM project_bot_consults q JOIN line ON q.chat_id = line.id
                    WHERE q.home_chat_id IS NOT NULL
            )
            SELECT COALESCE(MAX(automation_run_id IS NOT NULL), 0),
                COALESCE(MAX(parent_chat_id IS NOT NULL AND parent_chat_id IS created_by_chat_id), 0),
                EXISTS(SELECT 1 FROM project_bot_consults WHERE chat_id = ?1)
            FROM chats WHERE id IN (SELECT id FROM line)";
        Ok(self.db.prepare_cached(sql)?.query_row(params![id], |row| {
            Ok(OpenedBy {
                automation: row.get(0)?,
                task: row.get(1)?,
                question: row.get(2)?,
            })
        })?)
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use mainframe_types::orchestration::OpenedBy;

    use crate::DatabaseManager;

    #[test]
    fn a_chat_is_traced_back_through_everything_that_opened_it() {
        let db = DatabaseManager::open(Path::new(":memory:")).unwrap();
        let sql = "INSERT INTO projects (id, name, path, created_at, last_opened_at)
                VALUES ('p', 'P', '/p', '', '');
            INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at,
                    automation_run_id, parent_chat_id, created_by_chat_id, deleted_at)
                VALUES ('mine', 'claude', 'p', '', '', NULL, NULL, NULL, NULL),
                ('side', 'claude', 'p', '', '', NULL, 'run', NULL, NULL),
                ('launched', 'claude', 'p', '', '', NULL, NULL, 'mine', NULL),
                ('run', 'claude', 'p', '', '', 'r1', NULL, NULL, 'gone'),
                ('by-run', 'claude', 'p', '', '', NULL, NULL, 'run', NULL),
                ('later', 'claude', 'p', '', '', NULL, NULL, 'by-run', NULL),
                ('task', 'claude', 'p', '', '', NULL, 'mine', 'mine', NULL),
                ('by-task', 'claude', 'p', '', '', NULL, NULL, 'task', NULL),
                ('answer', 'claude', 'p', '', '', NULL, NULL, NULL, NULL),
                ('by-answer', 'claude', 'p', '', '', NULL, NULL, 'answer', NULL);
            INSERT INTO project_bots (id, project_id, name, created_at)
                VALUES ('bot', 'p', 'Finch', '');
            INSERT INTO project_bot_consults (bot_id, request_id, question, chat_id, home_chat_id, created_at)
                VALUES ('bot', 'q', 'Why?', 'answer', 'run', '');";
        db.connection().execute_batch(sql).unwrap();
        for (id, automation, task, question) in [
            ("mine", false, false, false),
            ("side", false, false, false),
            ("launched", false, false, false),
            ("run", true, false, false),
            ("by-run", true, false, false),
            ("later", true, false, false),
            ("task", false, true, false),
            ("by-task", false, true, false),
            ("answer", true, false, true),
            ("by-answer", true, false, false),
            ("unknown", false, false, false),
        ] {
            let expected = OpenedBy {
                automation,
                task,
                question,
            };
            assert_eq!(db.chats.opened_by(id).unwrap(), expected, "{id}");
        }
    }
}
