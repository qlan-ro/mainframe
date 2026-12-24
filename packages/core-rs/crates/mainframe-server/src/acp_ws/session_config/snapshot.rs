//! The options a chat advertises right now. The tuning is what the live
//! session holds or, without one, what the next start resolves, so the
//! reported effort and features are what the next turn runs with.

use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_acp::session_config::{ConfigInputs, build_options};
use mainframe_chat::resolve_tuning_for_chat::resolve_tuning_for_chat;
use mainframe_types::acp::config::SessionConfigOption;
use mainframe_types::adapter::AdapterModel;
use mainframe_types::chat::{Chat, ResolvedTuning};
use mainframe_types::model_choice::{CliDefaults, catalog_model, find_model, inherits_model};
use mainframe_types::settings::ExecutionMode;

use super::cli_read::{self, CliRead};
use crate::ctx::AppCtx;

/// `None` when the chat does not exist.
pub(super) async fn current_options(
    ctx: &AppCtx,
    chat_id: &str,
) -> Option<Vec<SessionConfigOption>> {
    let (options, _) = build(ctx, chat_id, CliRead::Wait).await?;
    Some(options)
}

/// The options without waiting for the CLI, and whether a fuller list needs
/// a CLI read that is not cached yet.
pub(super) async fn setup_snapshot(
    ctx: &AppCtx,
    chat_id: &str,
) -> Option<(Vec<SessionConfigOption>, bool)> {
    build(ctx, chat_id, CliRead::Cached).await
}

async fn build(
    ctx: &AppCtx,
    chat_id: &str,
    how: CliRead,
) -> Option<(Vec<SessionConfigOption>, bool)> {
    let chat = ctx.chat.chat_manager.get_chat(chat_id)?;
    let Some(adapter) = ctx.core.adapter_registry.get(&chat.adapter_id) else {
        return Some((Vec::new(), false));
    };
    let models = adapter.catalog();
    let capabilities = adapter.capabilities();
    let running = running(ctx, &chat, &models, how).await;
    let options = build_options(&ConfigInputs {
        adapter_name: adapter.name(),
        models: &models,
        plan_mode_supported: capabilities.plan_mode,
        auto_mode_supported: capabilities.auto_mode,
        stored_model: chat.model.as_deref(),
        inherited_model: running.inherited.as_deref(),
        running: running.model,
        requested_mode: chat.permission_mode.unwrap_or(ExecutionMode::Default),
        effective_mode: chat.effective_permission_mode,
        plan_mode: chat.plan_mode.unwrap_or(false),
        tuning: &running.tuning,
    });
    Some((options, running.cli_missing))
}

/// What the session runs: its listed model, if any, and its tuning.
struct Running<'a> {
    model: Option<&'a AdapterModel>,
    /// The model an inheriting chat runs, for its "Provider default" label.
    inherited: Option<String>,
    tuning: ResolvedTuning,
    cli_missing: bool,
}

async fn running<'a>(
    ctx: &AppCtx,
    chat: &Chat,
    models: &'a [AdapterModel],
    how: CliRead,
) -> Running<'a> {
    let session_model = ctx
        .chat
        .chat_manager
        .get_session_for_chat(&chat.id)
        .and_then(|session| session.effort().model);
    let inherits = inherits_model(chat.model.as_deref());
    let missing = AtomicBool::new(false);
    let read = async || -> Option<CliDefaults> {
        let read = cli_read::defaults(ctx, chat, how).await;
        missing.fetch_or(read.is_none(), Ordering::Relaxed);
        read.flatten()
    };
    // An inheriting chat with no live session runs what the CLI is configured for.
    let from_cli = inherits && session_model.is_none();
    let early_cli = match from_cli {
        true => read().await,
        false => None,
    };
    let tuning = match ctx.chat.chat_manager.running_tuning(&chat.id) {
        Some(tuning) => tuning,
        None => {
            let model = session_model.as_deref();
            let cli = async {
                match from_cli {
                    true => early_cli.clone(),
                    false => read().await,
                }
            };
            resolve_tuning_for_chat(chat, model, &ctx.core.db, models, cli).await
        }
    };
    let configured = early_cli.and_then(|cli| cli.model);
    let (model, inherited) = running_model(models, chat, session_model, configured);
    Running {
        model,
        inherited,
        tuning,
        cli_missing: missing.into_inner(),
    }
}

/// The listed model the session runs and, for an inheriting chat, the model
/// it inherits: the live session's, else the one the CLI is configured for.
fn running_model<'a>(
    models: &'a [AdapterModel],
    chat: &Chat,
    session_model: Option<String>,
    configured: Option<String>,
) -> (Option<&'a AdapterModel>, Option<String>) {
    let inherits = inherits_model(chat.model.as_deref());
    let model = match inherits && session_model.is_none() {
        true => catalog_model(models, chat.model.as_deref(), configured.as_deref()),
        false => session_model
            .as_deref()
            .filter(|_| inherits)
            .or(chat.model.as_deref())
            .and_then(|id| find_model(models, id)),
    };
    let inherited = inherits
        .then(|| {
            session_model
                .or(configured)
                .or_else(|| model.map(|m| m.id.clone()))
        })
        .flatten();
    (model, inherited)
}
