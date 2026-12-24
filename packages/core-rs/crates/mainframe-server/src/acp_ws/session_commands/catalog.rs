//! One chat's list from its sources: the built-ins, its runtime's catalog
//! and the cached skills of its adapter at its working directory.

use mainframe_acp::commands::{CatalogEntry, CommandSources, effective_catalog};
use mainframe_services::commands::get_mainframe_commands;
use mainframe_types::acp::commands::AvailableCommand;
use mainframe_types::chat::Chat;
use mainframe_types::command::ProviderCommand;

use super::skills::SkillKey;
use crate::ctx::AppCtx;

/// What a chat's list depends on besides its skills.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) struct ChatScope {
    pub(super) adapter_id: String,
    pub(super) project_id: String,
    pub(super) directory: Option<String>,
}

impl ChatScope {
    pub(super) fn of(chat: &Chat) -> Self {
        Self {
            adapter_id: chat.adapter_id.clone(),
            project_id: chat.project_id.clone(),
            directory: chat.directory_override().map(str::to_owned),
        }
    }
}

/// The skill set `chat` reads: its adapter's, at the directory its session
/// runs in. `None` when that directory is unknown.
pub(super) async fn skill_key(ctx: &AppCtx, chat: &Chat) -> Option<SkillKey> {
    let project_path = if chat.no_project {
        None
    } else {
        ctx.require_project(&chat.project_id)
            .await
            .ok()
            .map(|project| project.path)
    };
    let cwd = mainframe_chat::chat_cwd::chat_cwd(chat, project_path)?;
    Some(SkillKey::new(&chat.adapter_id, cwd))
}

/// The chat's list and what runs each entry. `provider` is `None` until
/// its runtime reports a catalog.
pub(super) fn entries(
    ctx: &AppCtx,
    adapter_id: &str,
    provider: Option<&[ProviderCommand]>,
    skills: &[mainframe_types::skill::Skill],
) -> Vec<CatalogEntry> {
    effective_catalog(&CommandSources {
        adapter_id,
        builtins: &get_mainframe_commands(),
        provider,
        skills,
        structured_skills: structured_skills(ctx, adapter_id),
    })
}

/// Whether the adapter runs a skill from a selection naming its file.
pub(super) fn structured_skills(ctx: &AppCtx, adapter_id: &str) -> bool {
    ctx.core
        .adapter_registry
        .get(adapter_id)
        .and_then(|adapter| adapter.skills())
        .is_some_and(|skills| skills.structured_invocation())
}

pub(super) fn commands(entries: Vec<CatalogEntry>) -> Vec<AvailableCommand> {
    entries.into_iter().map(|entry| entry.command).collect()
}
