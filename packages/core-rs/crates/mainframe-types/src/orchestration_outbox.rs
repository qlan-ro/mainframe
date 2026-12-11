use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentOutboxEntry {
    pub entry_id: String,
    pub from_chat_id: String,
    pub preview: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub system_originated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivery: Option<OutboxDelivery>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutboxDelivery {
    Delivering,
    Stalled,
}

/// A task result a parent's queued input carries, settled when its provider takes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QueuedTaskResult {
    pub task_id: String,
    pub child_chat_id: String,
}

const RESULT_OPEN: &str = "<mainframe-task-result task=\"";
const RESULT_CLOSE: &str = "</mainframe-task-result>";

impl QueuedTaskResult {
    /// The results a task-result body's markers name, for rows queued before they were stored.
    pub fn parse_all(body: &str) -> Vec<Self> {
        body.match_indices(RESULT_OPEN)
            .filter_map(|(at, _)| {
                let (task_id, rest) = body[at + RESULT_OPEN.len()..].split_once('"')?;
                let (child_chat_id, _) = rest.strip_prefix(" chat=\"")?.split_once('"')?;
                Some(Self {
                    task_id: task_id.to_owned(),
                    child_chat_id: child_chat_id.to_owned(),
                })
            })
            .collect()
    }

    /// `body` without this result's block; `None` when it holds none.
    pub fn remove_from(&self, body: &str) -> Option<String> {
        let start = body.find(&format!("{RESULT_OPEN}{}\"", self.task_id))?;
        let end = start + body[start..].find(RESULT_CLOSE)? + RESULT_CLOSE.len();
        let before = body[..start].strip_suffix("\n\n").unwrap_or(&body[..start]);
        let after = body[end..].strip_prefix("\n\n").unwrap_or(&body[end..]);
        Some(match (before.is_empty(), after.is_empty()) {
            (false, false) => format!("{before}\n\n{after}"),
            _ => format!("{before}{after}"),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::QueuedTaskResult;

    fn block(task: &str) -> String {
        format!(
            "<mainframe-task-result task=\"{task}\" chat=\"{task}-chat\" status=\"completed\">\ntext\n</mainframe-task-result>"
        )
    }

    #[test]
    fn a_batch_body_names_its_results_and_drops_one_block() {
        let body = [block("a"), block("b"), block("c")].join("\n\n");
        let ids: Vec<_> = QueuedTaskResult::parse_all(&body)
            .into_iter()
            .map(|r| (r.task_id, r.child_chat_id))
            .collect();
        assert_eq!(
            ids,
            [("a", "a-chat"), ("b", "b-chat"), ("c", "c-chat")]
                .map(|(t, c)| (t.to_owned(), c.to_owned()))
        );
        let task = |id: &str| QueuedTaskResult {
            task_id: id.into(),
            child_chat_id: String::new(),
        };
        for (removed, rest) in [("a", ["b", "c"]), ("b", ["a", "c"]), ("c", ["a", "b"])] {
            let expected = rest.map(block).join("\n\n");
            assert_eq!(
                task(removed).remove_from(&body),
                Some(expected),
                "{removed}"
            );
        }
        assert_eq!(task("a").remove_from(&block("a")), Some(String::new()));
        assert_eq!(task("z").remove_from(&body), None);
    }
}
