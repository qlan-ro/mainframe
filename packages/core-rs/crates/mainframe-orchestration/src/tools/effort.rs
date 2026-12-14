//! The reasoning effort an agent asks for a new chat.

use mainframe_types::adapter::{AdapterModel, EffortLevel};
use mainframe_types::model_choice::{find_model, inherits_model};

use super::launch_common::Target;
use crate::errors::{ErrorCode, ToolError};
use crate::input::{check_opt_len, string_schema};
use crate::ports::LaunchWorkspace;
use crate::service::OrchestrationService;

const EFFORT_MAX: usize = 20;

pub(super) fn effort_schema() -> serde_json::Value {
    string_schema(
        EFFORT_MAX,
        "Reasoning effort: one of the model's supportedEfforts from capabilities. Omitted, the \
         chat gets the adapter's defaultEffort, else the model's. Set without a model, it also \
         fixes the chat to the model configured now.",
    )
}

pub(super) fn check_length(effort: Option<&str>) -> Result<(), ToolError> {
    check_opt_len("effort", effort, EFFORT_MAX)
}

/// The level named by `effort`, refused unless the model the chat will run on supports it.
/// That model is then fixed in `target`, so a later config change cannot swap it.
pub(super) async fn resolve_effort(
    svc: &OrchestrationService,
    effort: Option<&str>,
    target: &mut Target,
    project_id: &str,
    workspace: &LaunchWorkspace,
) -> Result<Option<EffortLevel>, ToolError> {
    let Some(effort) = effort else {
        return Ok(None);
    };
    if target.model.is_none() {
        target.model = svc.port.launch_defaults(&target.adapter.id).await.model;
    }
    let adapter = &target.adapter;
    let id = match target.model.take() {
        Some(id) if !inherits_model(Some(&id)) => id,
        _ => svc
            .port
            .configured_model(&adapter.id, project_id, workspace)
            .await?
            .ok_or_else(|| {
                refused(format!(
                    "The model adapter {} is configured for could not be read, so effort {effort} \
                     cannot be checked. Omit effort or name a model from capabilities.",
                    adapter.id
                ))
            })?,
    };
    let Some(model) = find_model(&adapter.models, &id) else {
        return Err(refused(format!(
            "The efforts of model {id} on adapter {} are unknown. Omit effort or name a model from capabilities.",
            adapter.id
        )));
    };
    let level = supported_level(model, effort)?;
    target.model = Some(id);
    Ok(Some(level))
}

fn supported_level(model: &AdapterModel, effort: &str) -> Result<EffortLevel, ToolError> {
    let supported = model.supported_efforts.as_deref().unwrap_or_default();
    if supported.is_empty() {
        return Err(refused(format!(
            "Model {} has no reasoning effort setting. Omit effort.",
            model.id
        )));
    }
    let names: Vec<_> = supported.iter().map(|level| level.as_str()).collect();
    match names.iter().position(|name| *name == effort) {
        Some(index) => Ok(supported[index]),
        None => Err(refused(format!(
            "Model {} does not support effort {effort}. Supported: {}.",
            model.id,
            names.join(", ")
        ))),
    }
}

fn refused(message: String) -> ToolError {
    ToolError::new(ErrorCode::EffortUnsupported, message)
}

#[cfg(test)]
#[path = "effort_tests.rs"]
mod tests;
