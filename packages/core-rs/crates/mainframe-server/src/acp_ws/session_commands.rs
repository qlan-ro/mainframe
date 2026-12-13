//! ACP slash commands on the facade. A session's list joins the daemon's
//! built-ins, the commands its provider advertises and the skills its
//! runtime loads at the session's working directory (`catalog.rs`). Skills
//! come from a cache that a setup reply never waits on: a stale or missing
//! scan runs after it (`skills.rs`). The list last sent for a chat is the one
//! every connection where it is active holds, so a change reaches all of
//! them once, whatever noticed it (`feed.rs`, `watch.rs`). A prompt whose
//! first text block names a built-in runs it (`builtin_invocation`); every
//! other listed name reaches the agent as typed, which runs its own commands
//! and skills.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use mainframe_acp::prompt::SlashInvocation;
use mainframe_chat::chat_manager::CommandMeta;
use mainframe_runtime::sync::KeyedMutex;
use mainframe_services::commands::find_mainframe_command;
use mainframe_types::sync::LockExt as _;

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

/// The built-in a prompt runs, when its first text block names one. Built-ins
/// win every name conflict, so a built-in's name is always on the list.
pub(crate) fn builtin_invocation(slash: Option<&SlashInvocation>) -> Option<CommandMeta> {
    let slash = slash?;
    let builtin = find_mainframe_command(&slash.name)?;
    Some(CommandMeta {
        name: builtin.name,
        source: builtin.source,
        args: slash.input.clone(),
    })
}
