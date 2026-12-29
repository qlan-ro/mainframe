//! Turn-scoped notification handlers, kept apart from `event_mapper.rs` to keep
//! that file under the 300-line ceiling.

use std::sync::Arc;

use mainframe_adapter_api::{ControlRequest, SessionSink};
use mainframe_types::adapter::{ContextUsage, MessageUsage, SessionResult};
use mainframe_types::stopped::LimitReached;
use nanoid::nanoid;
use serde_json::json;

use crate::codex_error_info::is_usage_limit;
use crate::collab_activity::end_all_activity;
use crate::collab_card;
use crate::context_window::known_context_window;
use crate::event_mapper::{Owner, resolve_owner};
use crate::session_state::{CodexSessionState, CurrentTurnPlan, LastUsage};
use crate::turn_error::explain_turn_error;
use crate::types::{
    PlanDeltaParams, TokenUsageUpdatedParams, TurnCompleted, TurnCompletedParams, TurnStartedParams,
};

/// Turn/usage bookkeeping describes the parent's own turn only — a spawned
/// child runs its own turns on its own thread, and must not overwrite or clear
/// the parent's state.
pub(crate) fn handle_turn_started(params: TurnStartedParams, state: &mut CodexSessionState) {
    let parent = match resolve_owner(params.thread_id.as_deref(), state) {
        Owner::Parent => None,
        Owner::Child(ref t) => state.card_for_thread(t).map(|c| c.card_id.clone()),
        Owner::Unknown => return,
    };
    if let Some(thread) = params.thread_id.as_deref().filter(|t| !t.is_empty())
        && state.thread_id.is_some()
    {
        state
            .presentation
            .start(thread, &params.turn.id, parent, &params.turn.timing);
    }
    if !matches!(
        resolve_owner(params.thread_id.as_deref(), state),
        Owner::Unknown
    ) {
        let thread = params
            .thread_id
            .as_deref()
            .or(state.thread_id.as_deref())
            .unwrap_or_default();
        state.command_state.start_turn(thread, &params.turn.id);
    }
    if !matches!(
        resolve_owner(params.thread_id.as_deref(), state),
        Owner::Parent
    ) {
        return;
    }
    state.current_turn_plan = None;
    state.current_turn_id = Some(params.turn.id);
    state.turn_start_pending = false;
    state.running_tools.clear();
    state.compaction_emitted = false;
    // A new parent turn starting must not inherit the previous turn's
    // in-flight agent-message text — a child's own turn/started
    // never reaches here (the `Owner::Parent` check above returned already).
    state.agent_message_partial.clear();
}

/// Plan text describes the parent's current turn only: the approval card for
/// leaving plan mode shows it, so a child's or a finished turn's delta must not
/// replace it.
pub(crate) fn handle_plan_delta(params: PlanDeltaParams, state: &mut CodexSessionState) {
    let PlanDeltaParams {
        thread_id,
        turn_id,
        item_id,
        delta,
    } = params;
    if !matches!(resolve_owner(thread_id.as_deref(), state), Owner::Parent)
        || turn_id
            .as_ref()
            .is_some_and(|turn| state.current_turn_id.as_ref() != Some(turn))
    {
        return;
    }
    let text = match &state.current_turn_plan {
        Some(prev) if prev.id == item_id => format!("{}{}", prev.text, delta),
        _ => delta,
    };
    state.current_turn_plan = Some(CurrentTurnPlan { id: item_id, text });
}

pub(crate) fn handle_turn_completed(
    params: TurnCompletedParams,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    if matches!(
        resolve_owner(params.thread_id.as_deref(), state),
        Owner::Parent
    ) && (state.reconciled_inactive_turn.as_ref() == Some(&params.turn.id)
        || state
            .current_turn_id
            .as_ref()
            .is_some_and(|id| id != &params.turn.id))
    {
        return;
    }
    settle_presentation(&params, sink, state);
    match resolve_owner(params.thread_id.as_deref(), state) {
        Owner::Child(t) => {
            state.command_state.end_turn(&t, &params.turn.id);
            collab_card::on_sub_agent_turn_completed(&t, &params.turn.status, sink, state);
            return;
        }
        Owner::Unknown => {
            tracing::debug!("dropping turn/completed from an unregistered thread");
            return;
        }
        Owner::Parent => {}
    }

    finish_parent(params, sink, state);
}
fn finish_parent(
    params: TurnCompletedParams,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    // A card the child never resolved itself (no `wait`, no own `turn/completed`)
    // closes here so it does not stay open forever once the parent moves on.
    collab_card::resolve_open_cards_on_parent_turn_end(sink, state);
    state.raw_spawn_briefs.clear();
    // Backstop: a row whose card was already resolved by another route can
    // never survive the turn.
    end_all_activity(state);

    let thread = params
        .thread_id
        .as_deref()
        .or(state.thread_id.as_deref())
        .unwrap_or_default();
    state.command_state.end_parent_turn(thread, &params.turn.id);
    let plan = state
        .current_turn_plan
        .take()
        .filter(|plan| params.turn.status == "completed" && !plan.text.trim().is_empty());
    state.current_turn_id = None;
    state.settle_steers(sink.as_ref());
    state.turn_start_pending = false;
    state.running_tools.clear();
    // Any status (completed/failed/interrupted) ends the turn's
    // in-flight agent-message accumulation — a stale delta for this turn
    // must find no current_turn_id to match against afterward.
    state.agent_message_partial.clear();
    emit_parent_turn_result(params.turn, sink, state);
    if let Some(plan) = plan {
        ask_to_approve(plan, sink, state);
    }
}

/// Codex ends its turn with the plan and leaves asking about it to the client.
/// Asked after the turn's result, which settles every card still open.
fn ask_to_approve(
    plan: CurrentTurnPlan,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    let request_id = nanoid!();
    state.finished_plan = Some(request_id.clone());
    sink.on_permission(ControlRequest {
        // No tool call asked, so the card names none.
        tool_use_id: request_id.clone(),
        request_id,
        tool_name: "ExitPlanMode".to_owned(),
        input: [
            ("plan".to_owned(), json!(plan.text)),
            ("allowedPrompts".to_owned(), json!([])),
        ]
        .into(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    });
}

fn settle_presentation(
    params: &TurnCompletedParams,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    if let Some(thread) = params.thread_id.as_deref() {
        state
            .presentation
            .reconcile(thread, &params.turn.id, &params.turn.items, sink.as_ref());
        state.presentation.finish(
            thread,
            &params.turn.id,
            &params.turn.status,
            &params.turn.timing,
            sink.as_ref(),
        );
    }
}

fn emit_parent_turn_result(
    turn: TurnCompleted,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    let is_error = turn.status == "failed" || turn.status == "interrupted";
    if is_error {
        tracing::warn!(
            turn_id = %turn.id,
            status = %turn.status,
            reason = turn.error.as_ref().map(|e| e.message.as_str()).unwrap_or(""),
            "turn ended in error"
        );
    }

    let usage = state.last_usage.as_ref().map(|lu| MessageUsage {
        input_tokens: Some(lu.input_tokens),
        output_tokens: Some(lu.output_tokens),
        cache_creation_input_tokens: None,
        cache_read_input_tokens: lu.cache_read_input_tokens,
    });
    sink.on_result(SessionResult {
        limit: turn
            .error
            .as_ref()
            .filter(|error| is_usage_limit(error.codex_error_info.as_ref()))
            .map(|_| LimitReached::default()),
        total_cost_usd: Some(0.0),
        usage,
        // Codex has no distinct per-turn context total (#423 is Claude-only), so the
        // adapter reports this turn's raw input usage as the context size. None (no
        // usage yet) keeps the stored size.
        context_tokens: state.last_usage.as_ref().map(|lu| lu.input_tokens),
        subtype: match turn.status.as_str() {
            "interrupted" => Some("interrupted".to_owned()),
            "failed" => Some("error_during_execution".to_owned()),
            "completed" => Some("success".to_owned()),
            _ => None,
        },
        is_error: Some(is_error),
        result: turn.error.as_ref().map(explain_turn_error),
    });
    state.last_usage = None;
}

pub(crate) fn handle_token_usage(
    params: TokenUsageUpdatedParams,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    if !matches!(
        resolve_owner(params.thread_id.as_deref(), state),
        Owner::Parent
    ) {
        return;
    }
    let Some(usage) = params.resolved_usage() else {
        tracing::debug!("tokenUsage/updated carried neither usage nor tokenUsage — skipped");
        return;
    };
    let window = resolve_context_window(&params, state);
    state.last_usage = Some(LastUsage {
        input_tokens: usage.input_tokens,
        output_tokens: usage.output_tokens,
        cache_read_input_tokens: usage.cached_input_tokens,
    });

    let Some(max_tokens) = window else {
        tracing::debug!("tokenUsage/updated has no resolvable context window — skipped");
        return;
    };
    sink.on_context_usage(ContextUsage {
        percentage: usage.input_tokens as f64 / max_tokens as f64 * 100.0,
        total_tokens: usage.input_tokens,
        max_tokens,
        // app-server reports token types, not what fills the window.
        ..Default::default()
    });
}

/// The wire's own `tokenUsage.modelContextWindow` (authoritative, reflects any
/// remote catalog override) when present, else the packaged table's window
/// for the turn's resolved model — no default here, an unresolvable id must
/// emit nothing rather than guess a percentage against a window that may not
/// match the real model.
fn resolve_context_window(
    params: &TokenUsageUpdatedParams,
    state: &CodexSessionState,
) -> Option<i64> {
    let wire_window = params
        .token_usage
        .as_ref()
        .and_then(|envelope| envelope.model_context_window)
        .filter(|w| *w > 0);
    wire_window.or_else(|| known_context_window(state.resolved_turn_model.as_deref()))
}

#[cfg(test)]
#[path = "turn_lifecycle_tests.rs"]
mod tests;
