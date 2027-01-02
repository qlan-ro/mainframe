//! `capabilities`: who the caller is, what it may start, and the limits.

use serde::Deserialize;
use serde_json::{Map, Value, json};

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::settings::{EXECUTION_MODES, ExecutionMode};

use super::ToolDef;
use super::launch_common::inherited_workspace;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, object_schema, parse_args};
use crate::policy::{
    DEFAULT_WAIT_MS, MAX_ACTIVE_TASKS_PER_TREE, MAX_DEPTH, MAX_SINGLE_WAIT_MS, MAX_WAIT_MS,
    READ_MAX_CHARS, READ_MAX_ITEMS, effective_mode_rank, leaves_sandbox, mode_label_supported,
    mode_meaning,
};
use crate::ports::{AdapterView, ChatView};
use crate::service::OrchestrationService;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Mainframe capabilities",
        description: "Describe the calling chat (adapter, model, permission mode, plan mode, \
            orchestration depth), the installed adapters with their models and reasoning efforts, \
            the permission modes this chat may grant on each adapter, and the orchestration \
            limits. A chat without a project also gets the user's projects. Call this before \
            launching or delegating to pick a valid adapter, model and effort. An adapter's \
            defaultEffort is what its user configured (null: each model's own defaultEffort applies; \
            unknown: it could not be read); defaultUltracode true runs \
            models that support it at xhigh whatever effort you pass.",
        input_schema: object_schema(json!({}), &[]),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        Ok(())
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let _: Input = parse_args(args)?;
    let caller = svc.caller_chat(ctx).await?;
    let depth = svc.depth_of(&caller).await?;
    let adapters = svc.port.adapters().await;
    // Keyed by adapter, not one flat list: the ceiling compares *effective*
    // privilege (`policy::effective_mode_rank`), which a mode's label does not
    // carry across providers.
    let mut allowed_modes = Map::new();
    let mut mode_meanings = Map::new();
    for adapter in &adapters {
        let allowed = allowed_modes_on(adapter, &caller);
        let meanings: Map<_, _> = allowed
            .iter()
            .map(|mode| {
                (
                    mode.as_str().to_string(),
                    json!(mode_meaning(&adapter.id, *mode)),
                )
            })
            .collect();
        allowed_modes.insert(adapter.id.clone(), json!(allowed));
        mode_meanings.insert(adapter.id.clone(), meanings.into());
    }
    let mut adapter_entries = Vec::with_capacity(adapters.len());
    for adapter in &adapters {
        adapter_entries.push(adapter_json(svc, adapter, &caller).await?);
    }
    // It has no project to start work in by default, and no other tool names one.
    let projects = match caller.project_id.as_str() {
        NO_PROJECT_ID => Some(svc.port.projects().await?),
        _ => None,
    };
    Ok(json!({
        "projects": projects,
        "caller": {
            "chatId": caller.id,
            "projectId": caller.project_id,
            "adapterId": caller.adapter_id,
            "model": caller.model,
            "permissionMode": caller.permission_mode,
            "planMode": caller.plan_mode,
            "depth": depth,
        },
        "adapters": adapter_entries,
        "allowedPermissionModes": allowed_modes,
        "permissionModeMeanings": mode_meanings,
        "limits": limits(svc, &caller.id).await?,
    }))
}

async fn limits(svc: &OrchestrationService, caller_id: &str) -> Result<Value, ToolError> {
    Ok(json!({
        "maxDepth": MAX_DEPTH,
        "maxActiveTasksPerTree": MAX_ACTIVE_TASKS_PER_TREE,
        "activeTasksInTree": svc.open_tasks_in_tree(caller_id).await?,
        "launchesRemaining": svc.limiter.remaining(caller_id),
        "defaultWaitMs": DEFAULT_WAIT_MS,
        "maxWaitMs": MAX_WAIT_MS,
        "maxSingleWaitMs": MAX_SINGLE_WAIT_MS,
        "readMaxItems": READ_MAX_ITEMS,
        "readMaxChars": READ_MAX_CHARS,
    }))
}

/// The modes `caller` may give a chat on `adapter`. Empty when it may start none there.
fn allowed_modes_on(adapter: &AdapterView, caller: &ChatView) -> Vec<ExecutionMode> {
    if leaves_sandbox(&caller.privileges(), &adapter.id) {
        return Vec::new();
    }
    let caller_rank = effective_mode_rank(&caller.adapter_id, caller.permission_mode);
    EXECUTION_MODES
        .into_iter()
        .filter(|mode| mode_label_supported(*mode, adapter.auto_mode))
        .filter(|mode| effective_mode_rank(&adapter.id, *mode) <= caller_rank)
        .collect()
}

async fn adapter_json(
    svc: &OrchestrationService,
    adapter: &AdapterView,
    caller: &ChatView,
) -> Result<Value, ToolError> {
    let mut entry = json!({
        "id": adapter.id,
        "name": adapter.name,
        "installed": adapter.installed,
        "available": adapter.available,
        "unavailableReason": adapter.unavailable_reason,
        "models": adapter.models.iter()
            .map(|m| json!({
                "id": m.id,
                "label": m.label,
                "supportedEfforts": m.supported_efforts.as_deref().unwrap_or_default(),
                "defaultEffort": m.default_effort,
            }))
            .collect::<Vec<_>>(),
        "steer": adapter.steer,
    });
    if adapter.available {
        let defaults = svc.port.launch_defaults(&adapter.id).await;
        entry["defaultEffort"] = match defaults.effort {
            Some(effort) => json!(effort),
            None => configured_effort(svc, adapter, caller).await?,
        };
        entry["defaultUltracode"] = json!(defaults.ultracode);
    }
    Ok(entry)
}

/// The effort the adapter's CLI is configured for where the caller runs.
async fn configured_effort(
    svc: &OrchestrationService,
    adapter: &AdapterView,
    caller: &ChatView,
) -> Result<Value, ToolError> {
    let workspace = inherited_workspace(caller);
    let cli = svc
        .port
        .cli_defaults(&adapter.id, &caller.project_id, &workspace)
        .await?;
    Ok(cli.map_or_else(|| json!("unknown"), |cli| json!(cli.effort)))
}

#[cfg(test)]
#[path = "capabilities_tests.rs"]
mod tests;
