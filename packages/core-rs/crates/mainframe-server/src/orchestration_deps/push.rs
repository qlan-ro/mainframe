//! The push for a delegated child's permission prompt or credential request.
//! The user answers a prompt from the `delegate_task` card in the parent's
//! transcript, and a task chat has no sidebar row of its own, so the push
//! names both chats and opens the top-level chat that lists the task (spec:
//! "Permission prompts in children").

use mainframe_db::DbError;
use mainframe_types::chat::Chat;

use crate::db::Db;

/// The sidebar's own fallback, so a push and the row read the same.
const UNTITLED: &str = "Untitled session";

/// Task depth is capped well below this; the bound only guards a corrupt
/// lineage cycle.
pub(crate) const MAX_ANCESTORS: usize = 16;

/// What a delegated child's push says and where it leads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DelegatedPush {
    /// `"<child>" (sub-agent of "<parent>") <needs>`.
    pub body: String,
    /// The nearest ancestor that is not itself a task chat: the chat the
    /// push opens, whose card holds the gate.
    pub open_chat_id: String,
}

/// `Some` when `chat_id` is a delegated child; `None` for any other chat,
/// which keeps its usual body and opens itself.
pub(crate) async fn delegated_permission_push(
    db: &Db,
    chat_id: &str,
    needs: &'static str,
) -> Option<DelegatedPush> {
    let id = chat_id.to_string();
    let read = db
        .call(move |d| {
            let Some(child) = d.chats.get(&id)? else {
                return Ok(None);
            };
            let Some(parent_id) = shown_on(&child) else {
                return Ok(None);
            };
            let parent = d.chats.get(&parent_id)?;
            let name = |id: &str, chat: Option<&Chat>| -> Result<String, DbError> {
                let bot = d.project_bots.placed_name(id)?;
                Ok(bot.unwrap_or_else(|| title(chat)))
            };
            let names = (name(&id, Some(&child))?, name(&parent_id, parent.as_ref())?);
            let mut open_chat_id = parent_id;
            let mut cursor = parent;
            for _ in 0..MAX_ANCESTORS {
                let Some(next) = cursor.as_ref().and_then(shown_on) else {
                    break;
                };
                cursor = d.chats.get(&next)?;
                open_chat_id = next;
            }
            Ok(Some(DelegatedPush {
                body: body(&child, &names, needs),
                open_chat_id,
            }))
        })
        .await;
    match read {
        Ok(push) => push,
        Err(err) => {
            tracing::warn!(chat_id, error = %err, "failed to read a delegated chat for its push");
            None
        }
    }
}

/// The parent a task chat nests under; `None` for a chat no agent delegated.
pub(crate) fn task_parent(chat: &Chat) -> Option<String> {
    chat.orchestration.delegation.as_ref()?;
    chat.parent_chat_id.clone().flatten()
}

/// The chat a request of `chat` shows in: its task's parent, or the one that asked the bot.
fn shown_on(chat: &Chat) -> Option<String> {
    task_parent(chat).or_else(|| chat.orchestration.asked_by_chat_id.clone())
}

fn title(chat: Option<&Chat>) -> String {
    let title = chat.and_then(|chat| chat.title.as_deref()).map(str::trim);
    title.filter(|t| !t.is_empty()).unwrap_or(UNTITLED).into()
}

fn body(child: &Chat, (name, parent): &(String, String), needs: &str) -> String {
    let how = match child.orchestration.delegation {
        Some(_) => "sub-agent of",
        None => "asked in",
    };
    format!("\"{name}\" ({how} \"{parent}\") {needs}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_blank_title_reads_as_an_untitled_session() {
        let chat = |title: Option<&str>| Chat {
            title: title.map(str::to_owned),
            ..Chat::default()
        };
        assert_eq!(title(Some(&chat(Some(" Ship v2 ")))), "Ship v2");
        for blank in [None, Some(chat(None)), Some(chat(Some("  ")))] {
            assert_eq!(title(blank.as_ref()), UNTITLED);
        }
    }
}
