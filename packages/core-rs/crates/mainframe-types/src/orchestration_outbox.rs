//! Messages Mainframe holds for a busy chat until it is idle (a `chat_send`
//! in queue mode, or a task result owed to a parent), and the results a
//! queued row carries.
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
const RESULT_CLOSE: &str = "\n</mainframe-task-result>";

impl QueuedTaskResult {
    pub fn answer(error: Option<&str>, summary: Option<&str>) -> String {
        error
            .into_iter()
            .chain(summary)
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    pub fn legacy<E>(
        mut body: &str,
        mut lookup: impl FnMut(&Self) -> Result<Option<String>, E>,
    ) -> Result<Option<Vec<Self>>, E> {
        let mut results = Vec::new();
        loop {
            let Some((header, text)) = body.split_once('\n') else {
                return Ok(None);
            };
            let Some(result) = QueuedTaskResult::leading(header) else {
                return Ok(None);
            };
            if !header.ends_with('>')
                || crate::task_result::task_results(&format!("{header}{RESULT_CLOSE}")).len() != 1
            {
                return Ok(None);
            }
            let Some(answer_text) = text.strip_suffix(RESULT_CLOSE) else {
                return Ok(None);
            };
            if !answer_text.contains(RESULT_CLOSE) {
                results.push(result);
                return Ok(Some(results));
            }
            // A quoted boundary is indistinguishable from a sibling until the stored answer ends.
            let Some(answer) = lookup(&result)? else {
                if results.is_empty() {
                    return Ok(None);
                }
                // The verified prefix ends here. Keep this unknown block and its tail together.
                results.push(result);
                return Ok(Some(results));
            };
            let Some(tail) = text.strip_prefix(&answer) else {
                return Ok(None);
            };
            results.push(result);
            if tail == RESULT_CLOSE {
                return Ok(Some(results));
            }
            let Some(next) = tail
                .strip_prefix(RESULT_CLOSE)
                .and_then(|s| s.strip_prefix("\n\n"))
            else {
                return Ok(None);
            };
            body = next;
        }
    }

    /// The result opening a body queued before rows stored theirs. Later
    /// markers are left out: a result's text can quote one.
    pub fn leading(body: &str) -> Option<Self> {
        let (task_id, rest) = body.strip_prefix(RESULT_OPEN)?.split_once('"')?;
        let (child_chat_id, _) = rest.strip_prefix(" chat=\"")?.split_once('"')?;
        Some(Self {
            task_id: task_id.to_owned(),
            child_chat_id: child_chat_id.to_owned(),
        })
    }

    /// `body`, the blocks of `results` in order, without `task_id`'s block.
    /// `None` when any boundary is ambiguous, as result text can quote markers.
    pub fn remove(results: &[Self], body: &str, task_id: &str) -> Option<String> {
        let at = results.iter().position(|r| r.task_id == task_id)?;
        let mut blocks = Self::blocks(results, body)?;
        blocks.remove(at);
        Some(blocks.join("\n\n"))
    }

    fn opening(&self) -> String {
        format!(
            "{RESULT_OPEN}{}\" chat=\"{}\" ",
            self.task_id, self.child_chat_id
        )
    }

    /// Each result's block, cut where exactly one boundary names the next result.
    fn blocks<'a>(results: &[Self], body: &'a str) -> Option<Vec<&'a str>> {
        let (first, rest) = results.split_first()?;
        if !body.starts_with(&first.opening()) || !body.ends_with(RESULT_CLOSE) {
            return None;
        }
        let (mut blocks, mut start) = (Vec::with_capacity(results.len()), 0);
        for result in rest {
            let boundary = format!("{RESULT_CLOSE}\n\n{}", result.opening());
            let mut found = body.match_indices(&boundary).map(|(at, _)| at);
            let end = found.next()? + RESULT_CLOSE.len();
            if found.next().is_some() || end <= start {
                return None;
            }
            blocks.push(&body[start..end]);
            start = end + 2;
        }
        blocks.push(&body[start..]);
        Some(blocks)
    }
}

#[cfg(test)]
#[path = "orchestration_outbox_tests.rs"]
mod tests;
