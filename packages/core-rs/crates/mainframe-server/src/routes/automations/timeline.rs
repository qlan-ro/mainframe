//! What a run's steps did. A result over 32 KB stays out of the timeline and
//! has its own route.

use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::Response;
use mainframe_automations::store::RunRecord;
use mainframe_types::automation::AutomationTimelineEntry;
use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::{engine, engine_error, unavailable};
use crate::ctx::AppCtx;
use crate::respond::{fail, ok};

const PREVIEW_MAX_BYTES: usize = 32 * 1024;
const OUTPUT_MAX_BYTES: usize = 1024 * 1024;

pub(super) fn project_timeline(run: &RunRecord) -> Vec<AutomationTimelineEntry> {
    run.checkpoint
        .steps
        .iter()
        // Engine markers are not user steps: none has a verb the editor could
        // render, and surfacing one would put an unknown kind in front of the
        // run view.
        .filter(|(_, entry)| !entry.kind.is_engine_marker())
        .map(|(step_ref, entry)| AutomationTimelineEntry {
            step_ref: step_ref.clone(),
            step_id: entry.step_id.clone(),
            kind: entry.kind.as_str().to_string(),
            status: entry.status,
            output_preview: output_preview(entry.shown_outputs()),
            error: entry.error.clone(),
            sent: entry.sent.clone(),
            chat_id: entry.chat_id.clone(),
            interaction_id: entry.interaction_id.clone(),
            started_at: entry.started_at,
            finished_at: entry.finished_at,
        })
        .collect()
}

/// Whole-JSON preview or a loud truncation marker — never a partial JSON
/// document.
pub(super) fn output_preview(outputs: Option<&Map<String, Value>>) -> Option<String> {
    let rendered = Value::Object(outputs?.clone()).to_string();
    if rendered.len() <= PREVIEW_MAX_BYTES {
        Some(rendered)
    } else {
        Some(format!("[truncated — {} bytes]", rendered.len()))
    }
}

#[derive(Deserialize)]
pub(super) struct OutputQuery {
    step: String,
}

/// One step's whole result, for the ones the timeline only gives the size of.
pub(super) async fn step_output(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(query): Query<OutputQuery>,
) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let run = match engine.get_run(&id).await {
        Ok(Some(run)) => run,
        Ok(None) => return fail(StatusCode::NOT_FOUND, "run not found"),
        Err(err) => return engine_error(err),
    };
    let entry = run.checkpoint.steps.get(&query.step);
    let outputs = entry
        .filter(|entry| !entry.kind.is_engine_marker())
        .and_then(|entry| entry.shown_outputs().cloned());
    let Some(outputs) = outputs else {
        return fail(StatusCode::NOT_FOUND, "This step has no result.");
    };
    let output = Value::Object(outputs).to_string();
    if output.len() > OUTPUT_MAX_BYTES {
        return fail(StatusCode::PAYLOAD_TOO_LARGE, too_large(output.len()));
    }
    ok(json!({ "output": output }))
}

fn too_large(bytes: usize) -> String {
    let megabytes = bytes.div_ceil(1024 * 1024 / 10);
    format!(
        "This result is {}.{} MB. Results over 1 MB can’t be shown here.",
        megabytes / 10,
        megabytes % 10
    )
}
