use super::*;
use mainframe_types::stopped::CutOff;

pub(super) fn handle_result_event(
    session: &ClaudeSession,
    event: &Value,
    sink: &dyn SessionSink,
    rejected_stop: bool,
) {
    session
        .state
        .lock_recover()
        .presentation
        .finish(event, sink);
    acknowledge_result_inputs(event, sink);
    surface_command_error(event, sink);
    session.end_compaction(sink);
    let last_usage = {
        let mut st = session.state.lock_recover();
        st.partial.clear();
        st.last_assistant_usage.take()
    };
    let (context_tokens, usage, tokens_input, tokens_output) = result_usage(last_usage, event);
    session.clear_interrupt_timer();

    tracing::debug!(
        session_id = %session.id,
        subtype = ?event.get("subtype"),
        "handling result event for parent session"
    );

    let rejected = session.state.lock_recover().limit_reached.take();
    let (result, cut_off) = failure(event, rejected);

    sink.on_result(SessionResult {
        cut_off,
        total_cost_usd: session_cost(event),
        usage: usage.as_ref().map(|u| MessageUsage {
            input_tokens: Some(tokens_input),
            output_tokens: Some(tokens_output),
            cache_creation_input_tokens: u.cache_creation_input_tokens,
            cache_read_input_tokens: u.cache_read_input_tokens,
        }),
        context_tokens,
        subtype: if rejected_stop {
            Some("interrupted".to_owned())
        } else {
            event
                .get("subtype")
                .and_then(Value::as_str)
                .map(str::to_string)
        },
        result,
        is_error: event.get("is_error").and_then(Value::as_bool),
    });
    session.request_context_usage();
}

fn session_cost(event: &Value) -> Option<f64> {
    event
        .get("total_cost_usd")
        .and_then(Value::as_f64)
        .filter(|cost| cost.is_finite() && *cost >= 0.0)
}

fn acknowledge_result_inputs(event: &Value, sink: &dyn SessionSink) {
    // Claude can omit user replays when synthetic prompts start a turn.
    let first = event["user_message_uuid"].as_str();
    let batch = event["user_message_uuids"].as_array().into_iter().flatten();
    let mut seen = std::collections::HashSet::new();
    for uuid in first.into_iter().chain(batch.filter_map(Value::as_str)) {
        if !uuid.is_empty() && seen.insert(uuid) {
            sink.on_queued_processed(uuid);
        }
    }
}

fn result_usage(
    last_usage: Option<MessageUsage>,
    event: &Value,
) -> (Option<i64>, Option<MessageUsage>, i64, i64) {
    let context_tokens = last_usage.as_ref().map(total_input_tokens);
    let usage: Option<MessageUsage> = last_usage.or_else(|| {
        event
            .get("usage")
            .and_then(|u| serde_json::from_value::<MessageUsage>(u.clone()).ok())
    });
    let tokens_input = usage.as_ref().map(total_input_tokens).unwrap_or(0);
    let tokens_output = usage.as_ref().and_then(|u| u.output_tokens).unwrap_or(0);
    (context_tokens, usage, tokens_input, tokens_output)
}

fn surface_command_error(event: &Value, sink: &dyn SessionSink) {
    let result_text = event
        .get("result")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if !result_text.is_empty() {
        let lower = result_text.to_lowercase();
        if lower.starts_with("unknown command:") || lower.starts_with("unknown skill:") {
            sink.on_cli_message(result_text);
        }
    }
}

/// Why the turn failed. An API error ends it as a success with its text in
/// `result` and no `errors`, and that text shows as an answer already, so it
/// is only taken for what cut the turn off.
fn failure(event: &Value, rejected: Option<CutOff>) -> (Option<String>, Option<CutOff>) {
    let errors = result_errors_detail(event);
    if event.get("is_error").and_then(Value::as_bool) != Some(true) {
        return (errors, None);
    }
    let answer = || event.get("result").and_then(Value::as_str);
    let text = errors.clone().or_else(|| answer().map(str::to_owned));
    let cut_off = crate::quota_rate_limit::cut_off(text.as_deref(), rejected);
    let result = if cut_off.is_some() { text } else { errors };
    (result, cut_off)
}

fn result_errors_detail(event: &Value) -> Option<String> {
    if event.get("is_error").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    let errors: Vec<&str> = event
        .get("errors")?
        .as_array()?
        .iter()
        .filter_map(Value::as_str)
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .collect();
    let headline = (*errors.last()?).to_owned();
    if errors.len() == 1 {
        return Some(headline);
    }
    let body: Vec<String> = errors.iter().map(|entry| format!("- {entry}")).collect();
    Some(format!("{headline}\n\n{}", body.join("\n")))
}

fn total_input_tokens(usage: &MessageUsage) -> i64 {
    usage
        .input_tokens
        .unwrap_or(0)
        .saturating_add(usage.cache_creation_input_tokens.unwrap_or(0))
        .saturating_add(usage.cache_read_input_tokens.unwrap_or(0))
}
