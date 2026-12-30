//! ACP slash commands on the facade. A session's list joins the daemon's
//! built-ins, its runtime's catalog and the skills its runtime loads at the
//! session's working directory (`catalog.rs`). Skills come from a cache that
//! a setup reply never waits on: a stale or missing scan runs after it
//! (`skills.rs`). The list last sent for a chat is the one every connection
//! where it is active holds, so a change reaches all of them once, whatever
//! noticed it (`feed.rs`, `watch.rs`). A prompt whose first text block names
//! a listed entry runs that entry ([`invocation`]): the daemon expands a
//! built-in, a runtime that selects skills by file gets the selection, and
//! any other name reaches the agent as typed.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use mainframe_acp::commands::{CommandTarget, resolve};
use mainframe_acp::prompt::SlashInvocation;
use mainframe_chat::chat_manager::{CommandMeta, Invocation};
use mainframe_runtime::sync::KeyedMutex;
use mainframe_services::commands::find_mainframe_command;
use mainframe_types::BoxFuture;
use mainframe_types::sync::LockExt as _;

use super::prompts::SlashResolver;
use crate::ctx::AppCtx;

mod catalog;
mod feed;
mod skills;
mod watch;

pub(crate) use feed::{CommandsGuard, inject, setup_commands, setup_reply};

/// The daemon's slash command state for every facade connection.
#[derive(Default)]
pub struct SessionCommands {
    skills: skills::SkillCache,
    sent: Mutex<HashMap<String, Sent>>,
    /// One per chat: computing a list and sending it happen under it.
    locks: KeyedMutex,
    watching: OnceLock<()>,
}

/// What the connections where a chat is active hold, and what it came from.
#[derive(Clone)]
struct Sent {
    print: u64,
    key: Option<skills::SkillKey>,
    scope: catalog::ChatScope,
}

impl SessionCommands {
    fn tracked(&self) -> Vec<String> {
        self.sent.lock_recover().keys().cloned().collect()
    }

    fn readers(&self, key: &skills::SkillKey) -> Vec<String> {
        let sent = self.sent.lock_recover();
        sent.iter()
            .filter(|(_, sent)| sent.key.as_ref() == Some(key))
            .map(|(chat_id, _)| chat_id.clone())
            .collect()
    }
}

/// Rescan the adapter's skills, every adapter's for `None`, after an edit,
/// so active sessions list what changed.
pub(crate) fn skills_changed(ctx: &Arc<AppCtx>, adapter_id: Option<&str>) {
    for (key, claim) in ctx.chat.commands.skills.invalidate(adapter_id) {
        feed::scan(ctx, key, claim);
    }
}

/// What a prompt naming `slash` runs in `chat_id`: `None` when the agent
/// reads the text itself or no entry has that exact name. Where a skill runs
/// only by selection, this waits for the first scan to list the skills.
pub(crate) async fn invocation(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
    slash: &SlashInvocation,
) -> Option<Invocation> {
    let chat = ctx.chat.chat_manager.get_chat(chat_id)?;
    let may_be_skill = !slash.name.contains('/') && find_mainframe_command(&slash.name).is_none();
    let skills = match catalog::skill_key(ctx, &chat).await {
        Some(key) if may_be_skill && catalog::structured_skills(ctx, &chat.adapter_id) => {
            feed::scanned_skills(ctx, &key).await
        }
        _ => Arc::default(),
    };
    let provider = ctx.chat.chat_manager.get_provider_commands(chat_id);
    let entries = catalog::entries(ctx, &chat.adapter_id, provider.as_deref(), &skills);
    match &resolve(&entries, &slash.name)?.target {
        CommandTarget::Builtin => Some(Invocation::Builtin(CommandMeta {
            name: slash.name.clone(),
            args: slash.input.clone(),
        })),
        CommandTarget::Skill(skill) => Some(Invocation::Skill(skill.clone())),
        CommandTarget::Text => None,
    }
}

/// What a queued prompt edited to `text` runs in `chat_id`, looked up as a
/// new prompt of that text would be.
pub(crate) async fn edit_invocation(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
    text: &str,
) -> Option<Invocation> {
    invocation(ctx, chat_id, &SlashInvocation::of_text(text)?).await
}

impl SlashResolver for AppCtx {
    fn invocation<'a>(
        self: Arc<Self>,
        session: &'a str,
        slash: &'a SlashInvocation,
    ) -> BoxFuture<'a, Option<Invocation>> {
        Box::pin(async move { invocation(&self, session, slash).await })
    }
}
