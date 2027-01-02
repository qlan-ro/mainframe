//! How a delegated task ended.

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::chat_text::truncate_with_ellipsis;
use mainframe_types::orchestration::{DelegatedTask, TaskRole, TaskStatus};

use crate::errors::{PortError, cap_chars};
use crate::policy::{ERROR_MESSAGE_CAP, SUMMARY_CAP};
use crate::state::last_assistant_text;

/// How a terminal task ended, and what the parent is told.
pub(crate) struct Outcome {
    pub status: TaskStatus,
    pub summary: Option<String>,
    pub error: Option<String>,
}

impl Outcome {
    /// An ending with nothing to summarize, only a reason.
    pub(crate) fn without_summary(status: TaskStatus, error: &str) -> Self {
        Self {
            status,
            summary: None,
            error: Some(error.to_string()),
        }
    }
}

/// The end of a task whose child never got its prompt, with the reason if the
/// model may read it.
pub(crate) fn not_started(why: &PortError) -> Outcome {
    let error = match why {
        PortError::Public(err) => &err.message,
        PortError::Internal(_) => "The task prompt could not be delivered.",
    };
    Outcome::without_summary(TaskStatus::Failed, error)
}

/// What an outcome calls the work: a started chat is no task.
pub(crate) fn noun(task: &DelegatedTask) -> &'static str {
    match task.role {
        TaskRole::Session => "session",
        _ => "task",
    }
}

/// What a finished child reports: a failed last turn leads with its error.
pub(crate) fn idle_outcome(messages: &[ChatMessage]) -> Outcome {
    let summary =
        Some(cap_chars(&last_assistant_text(messages), SUMMARY_CAP)).filter(|s| !s.is_empty());
    let error = messages
        .iter()
        .rev()
        .find(|m| m.r#type != ChatMessageType::System)
        .filter(|m| m.r#type == ChatMessageType::Error)
        .map(error_text);
    Outcome {
        status: match error {
            Some(_) => TaskStatus::Failed,
            None => TaskStatus::Completed,
        },
        summary,
        error,
    }
}

/// The whole answer a chat shows as `shown`, which is cut to the length of a notification.
pub(crate) fn whole_answer(messages: &[ChatMessage], shown: &str) -> Option<String> {
    let length = shown.chars().count();
    let texts = messages.iter().rev().map(std::slice::from_ref);
    texts
        .map(last_assistant_text)
        .find(|text| truncate_with_ellipsis(text, length) == shown)
        .map(|text| cap_chars(&text, SUMMARY_CAP))
}

/// What a child answered since its work was sent, with its `newest` answer. Over the cap, the
/// oldest text goes.
pub(crate) fn with_answer(earlier: Option<String>, newest: Option<String>) -> Option<String> {
    let (Some(earlier), Some(newest)) = (&earlier, &newest) else {
        return earlier.or(newest);
    };
    // A helper can end without another turn: the newest answer is then the one already kept.
    if earlier == newest || earlier.ends_with(&format!("\n\n{newest}")) {
        return Some(earlier.clone());
    }
    let all = format!("{earlier}\n\n{newest}");
    let over = all.chars().count().saturating_sub(SUMMARY_CAP);
    Some(all.chars().skip(over).collect())
}

fn error_text(message: &ChatMessage) -> String {
    let lines: Vec<&str> = message
        .content
        .iter()
        .filter_map(|block| match block {
            MessageContent::Node(MessageContentNode::Error { message, .. }) => {
                Some(message.as_str())
            }
            _ => None,
        })
        .collect();
    cap_chars(&lines.join("\n"), ERROR_MESSAGE_CAP)
}

pub(crate) fn failed_outcome(messages: &[ChatMessage], noun: &str) -> Outcome {
    let mut outcome = idle_outcome(messages);
    outcome.status = TaskStatus::Failed;
    outcome.error = outcome
        .error
        .or_else(|| Some(format!("The {noun}'s turn failed.")));
    outcome
}

pub(crate) fn interrupted_outcome(messages: &[ChatMessage], noun: &str) -> Outcome {
    let mut outcome = idle_outcome(messages);
    outcome.status = TaskStatus::Interrupted;
    outcome.error = outcome
        .error
        .or_else(|| Some(format!("The {noun} was interrupted.")));
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_newest_answer_stays_whole_when_all_answers_pass_the_cap() {
        let newest = "n".repeat(SUMMARY_CAP - 3);
        let kept = with_answer(Some("earlier".into()), Some(newest.clone()));
        assert_eq!(kept, Some(format!("r\n\n{newest}")));
    }

    #[test]
    fn an_answer_that_repeats_the_end_of_a_sentence_is_kept() {
        let kept = with_answer(Some("Not approved.".into()), Some("approved.".into()));
        assert_eq!(kept.as_deref(), Some("Not approved.\n\napproved."));
    }
}
