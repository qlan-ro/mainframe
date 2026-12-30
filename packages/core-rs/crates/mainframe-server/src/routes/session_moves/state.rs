//! What a chat keeps on the owner's own other worker besides its words and
//! files: how it runs, its pin, tags, pull requests and bookmarks.

use super::bot_exchanges::Copied;
use super::*;
use crate::routes::branch_sources::visible;
use mainframe_db::continuations::{Contents, Staging};
use mainframe_db::{DatabaseManager, DbError, turn_bookmarks, validate_tag_name};
use mainframe_types::adapter::{AdapterCapabilities, AdapterModel};
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::model_choice::{find_model, inherits_model};
use mainframe_types::moved_state::{MovedBookmark, MovedSettings, MovedState, MovedTag};
use mainframe_types::private_fork::MAX_FORK_BODY_BYTES;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::task_key::is_task_key;

const MAX_ID_CHARS: usize = 200;

/// The state of `chat`, whose `messages` went along as the rows in `copied`.
pub(super) async fn read(
    ctx: &AppCtx,
    chat: &str,
    messages: &[ChatMessage],
    copied: &[Copied],
) -> Result<MovedState, ApiError> {
    let id = chat.to_owned();
    let stored = ctx.core.db.call(move |db| stored(db, &id)).await?;
    let (mut state, bookmarks) = stored.ok_or_else(ApiError::chat_not_found)?;
    let marks = bookmarks.into_iter().filter_map(|mark| {
        Some(MovedBookmark {
            row: turn_row(&mark.message_id, messages, copied)?,
            excerpt: mark.excerpt,
            turn_time: mark.turn_time,
        })
    });
    state.bookmarks = marks.collect();
    Ok(state)
}

type Stored = (MovedState, Vec<turn_bookmarks::Bookmark>);

fn stored(db: &DatabaseManager, id: &str) -> Result<Option<Stored>, DbError> {
    let Some(chat) = db.chats.get(id)? else {
        return Ok(None);
    };
    let settings = MovedSettings::of(&chat);
    let mut tags = Vec::new();
    for name in chat.tags.iter().flatten() {
        tags.extend(db.tags.get(name)?.map(|tag| MovedTag {
            name: tag.name,
            color: tag.color,
        }));
    }
    let state = MovedState {
        settings,
        pinned: chat.pinned.unwrap_or(false),
        tags,
        pull_requests: chat.detected_prs.unwrap_or_default(),
        bookmarks: Vec::new(),
        task_key: chat.task_key,
    };
    Ok(Some((state, turn_bookmarks::list(db.connection(), id)?)))
}

/// The copied row that opens the turn starting at message `id`. A turn the agent
/// began by itself is part of the prompt's turn before it once copied. `None`
/// when nothing of the turn went along.
fn turn_row(id: &str, messages: &[ChatMessage], copied: &[Copied]) -> Option<usize> {
    let named = messages.iter().position(|message| message.id == id)?;
    let ahead = messages[named..].iter();
    let start = named + ahead.take_while(|m| leads_turn(m) || !visible(m)).count();
    let first = copied.iter().position(|row| row.message >= start)?;
    if copied[first].prompt && copied[first].message > start {
        return None;
    }
    let mut before = copied[..=first].iter().rev();
    before.find(|row| row.prompt).map(|row| row.row)
}

/// A compaction or provider switch belongs to the turn after it.
fn leads_turn(message: &ChatMessage) -> bool {
    let marks = |part: &MessageContent| {
        matches!(
            part,
            MessageContent::Node(
                MessageContentNode::Compaction { .. } | MessageContentNode::ProviderSwitch { .. }
            )
        )
    };
    message.r#type == ChatMessageType::System
        && !message.content.is_empty()
        && message.content.iter().all(marks)
}

/// An Auto the source's provider turned down runs as a mode that asks.
pub(super) fn as_it_runs(settings: &mut MovedSettings, auto_turned_down: bool) {
    if settings.permission_mode == ExecutionMode::Auto && auto_turned_down {
        settings.permission_mode = ExecutionMode::Default;
    }
}

/// Refuses to move a chat that got other settings since `staged` was read: a
/// change of settings leaves the chat's `updated_at` alone.
pub(super) fn unchanged(
    db: &DatabaseManager,
    chat: &str,
    staged: Option<&MovedSettings>,
) -> Result<(), DbError> {
    let mut now = db.chats.get(chat)?.map(|chat| MovedSettings::of(&chat));
    if let Some((now, staged)) = now.as_mut().zip(staged)
        && staged.permission_mode == ExecutionMode::Default
    {
        // `as_it_runs` staged a stored Auto this way.
        as_it_runs(now, true);
    }
    if staged.is_some() && staged != now.as_ref() {
        return Err(DbError::Invalid(
            "The session’s model or permissions changed. Review it again.".into(),
        ));
    }
    Ok(())
}

/// Checks what another worker sent, for a conversation of `rows` rows.
pub(super) fn check(state: &MovedState, rows: usize) -> Result<(), ApiError> {
    let settings = &state.settings;
    let id = |id: &str| {
        !id.trim().is_empty()
            && id.chars().count() <= MAX_ID_CHARS
            && !id.chars().any(char::is_control)
    };
    if !id(&settings.adapter_id) || !settings.model.as_deref().is_none_or(id) {
        return Err(invalid("Check the provider and model of this session."));
    }
    for tag in &state.tags {
        validate_tag_name(&tag.name)?;
    }
    let link = |url: &str| {
        (url.starts_with("https://") || url.starts_with("http://"))
            && !url.chars().any(|c| c.is_control() || c.is_whitespace())
    };
    if !state.pull_requests.iter().all(|pr| link(&pr.url)) {
        return Err(invalid("Check the pull requests of this session."));
    }
    if !state.task_key.as_deref().is_none_or(is_task_key) {
        return Err(invalid("Check the task of this session."));
    }
    let marks = |mark: &MovedBookmark| {
        mark.row < rows && mark.excerpt.chars().count() <= turn_bookmarks::MAX_EXCERPT_CHARS
    };
    if !state.bookmarks.iter().all(marks) {
        return Err(invalid("Check the bookmarks of this session."));
    }
    let size = serde_json::to_vec(state).map_or(usize::MAX, |json| json.len());
    if size > MAX_FORK_BODY_BYTES {
        return Err(invalid(
            "This session has too many bookmarks or pull requests.",
        ));
    }
    Ok(())
}

/// What the new chat keeps, as far as its provider here can. `None` for a chat
/// another person handed over.
pub(super) async fn kept(
    ctx: &AppCtx,
    record: &Staging,
    contents: &Contents,
) -> Option<MovedState> {
    if record.offer.is_some() {
        return None;
    }
    let id = &contents.adapter_id;
    let sent = contents.state.clone();
    let mut state = sent.unwrap_or_else(|| MovedState::asking(id));
    let registry = &ctx.core.adapter_registry;
    let able = |id: &str| registry.get(id).map(|adapter| adapter.capabilities());
    let was = able(&state.settings.adapter_id).unwrap_or_default();
    let is = able(id).unwrap_or_default();
    let listed = registry
        .list()
        .await
        .into_iter()
        .find(|info| info.id == *id);
    let models = listed.map(|info| info.models).unwrap_or_default();
    state.settings = fit(state.settings.on(id), was, is, &models);
    Some(state)
}

/// The rules of a provider switch, from what the provider `was` able to do to
/// what it `is` now. Auto on a provider without it ran as something stricter. A
/// model missing here leaves the choice to the default.
fn fit(
    mut settings: MovedSettings,
    was: AdapterCapabilities,
    is: AdapterCapabilities,
    models: &[AdapterModel],
) -> MovedSettings {
    let ran = was.mode_or_interactive(settings.permission_mode);
    settings.permission_mode = is.mode_or_interactive(ran);
    settings.plan_mode &= is.plan_mode;
    settings.model = settings.model.and_then(|id| {
        if inherits_model(Some(&id)) || models.is_empty() {
            return Some(id);
        }
        find_model(models, &id).map(|model| model.id.clone())
    });
    settings
}

#[cfg(test)]
#[path = "state_unit_tests.rs"]
mod tests;
