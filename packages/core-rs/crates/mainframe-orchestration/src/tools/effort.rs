//! The reasoning effort an agent asks for a new chat.

use mainframe_types::adapter::EffortLevel;
use mainframe_types::model_choice::catalog_model;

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
         chat gets the adapter's defaultEffort, else the model's.",
    )
}

pub(super) fn check_length(effort: Option<&str>) -> Result<(), ToolError> {
    check_opt_len("effort", effort, EFFORT_MAX)
}

/// The level named by `effort`, refused unless the model the chat will run on
/// supports it.
pub(super) async fn resolve_effort(
    svc: &OrchestrationService,
    effort: Option<&str>,
    target: &Target,
    project_id: &str,
    workspace: &LaunchWorkspace,
) -> Result<Option<EffortLevel>, ToolError> {
    let Some(effort) = effort else {
        return Ok(None);
    };
    let (adapter, models) = (&target.adapter, &target.adapter.models);
    let listed = models
        .iter()
        .find(|m| Some(m.id.as_str()) == target.model.as_deref());
    let model = match listed {
        Some(model) => Some(model),
        None => {
            let defaults = svc
                .port
                .launch_defaults(&adapter.id, project_id, workspace.directory())
                .await;
            let id = target.model.as_deref().or(defaults.model.as_deref());
            catalog_model(models, id, defaults.cli.as_ref())
        }
    };
    let Some(model) = model else {
        return Err(refused(format!(
            "Adapter {} lists no model to check effort {effort} against. Omit effort or name a model from capabilities.",
            adapter.id
        )));
    };
    let supported = model.supported_efforts.as_deref().unwrap_or_default();
    if supported.is_empty() {
        return Err(refused(format!(
            "Model {} has no reasoning effort setting. Omit effort.",
            model.id
        )));
    }
    let names: Vec<_> = supported.iter().map(|level| level.as_str()).collect();
    match names.iter().position(|name| *name == effort) {
        Some(index) => Ok(Some(supported[index])),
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
