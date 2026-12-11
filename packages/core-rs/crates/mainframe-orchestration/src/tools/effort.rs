//! The reasoning effort an agent asks for a new chat.

use mainframe_types::adapter::{AdapterModel, EffortLevel};
use mainframe_types::model_choice::inherits_model;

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
    if named(target).is_none() && inherits_model(target.model.as_deref()) {
        let cli = svc
            .port
            .cli_defaults(&target.adapter.id, project_id, workspace)
            .await?
            .ok_or_else(|| {
                refused(format!(
                    "The model adapter {} is configured for could not be read, so effort {effort} \
                     cannot be checked. Omit effort or name a model from capabilities.",
                    target.adapter.id
                ))
            })?;
        target.model = cli.model.or_else(|| target.model.take());
    }
    // Only an adapter that reports no model of its own still inherits here.
    let default = || {
        let models = target.adapter.models.iter();
        models
            .filter(|_| inherits_model(target.model.as_deref()))
            .find(|m| m.is_default == Some(true))
    };
    let Some(model) = named(target).or_else(default) else {
        return Err(refused(format!(
            "The efforts of model {} on adapter {} are unknown. Omit effort or name a model from capabilities.",
            target.model.as_deref().unwrap_or("default"),
            target.adapter.id
        )));
    };
    supported_level(model, effort).map(Some)
}

/// The catalog entry of the model the target names, by id or by what an alias resolves to.
fn named(target: &Target) -> Option<&AdapterModel> {
    let (id, models) = (target.model.as_deref()?, &target.adapter.models);
    let resolves = |m: &&AdapterModel| m.resolved_model.as_deref() == Some(id);
    models
        .iter()
        .find(|m| m.id == id)
        .or_else(|| models.iter().find(resolves))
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
