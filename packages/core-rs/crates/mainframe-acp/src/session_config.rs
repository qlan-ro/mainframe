//! The session config options a chat advertises over ACP, built from what
//! the daemon already resolves for it: the adapter catalog, the stored
//! choices, the CLI-reported mode and the tuning the session runs with.
//! Option ids are stable; which options appear depends on the adapter and
//! on the model the chat runs (an effort list exists only for a model with
//! efforts and offers `default` to clear a chosen effort; Ultracode fixes it
//! at `xhigh`).

use mainframe_types::acp::config::{ConfigKind, SelectOptions, SelectValue, SessionConfigOption};
use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::adapter::{AdapterCapabilities, AdapterModel, EffortLevel};
use mainframe_types::chat::ResolvedTuning;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use serde_json::json;

mod choice;
mod model;
pub use choice::{ChoiceError, ConfigChoice, ConfigFeature, resolve_choice};

pub mod ids {
    pub const MODEL: &str = "model";
    pub const EFFORT: &str = "effort";
    pub const FAST: &str = "fast";
    pub const ULTRACODE: &str = "ultracode";
    pub const ADAPTIVE_THINKING: &str = "adaptive_thinking";
    pub const MODE: &str = "mode";
    pub const PLAN: &str = "plan";
}

/// The select value that leaves a model or effort to the provider.
pub const PROVIDER_DEFAULT: &str = "default";

/// Everything the catalog depends on, already read and resolved.
pub struct ConfigInputs<'a> {
    pub adapter_name: &'a str,
    pub models: &'a [AdapterModel],
    pub capabilities: AdapterCapabilities,
    /// `None`, `""` and `"default"` leave the model to the provider.
    pub stored_model: Option<&'a str>,
    /// What a model left to the provider runs, when known.
    pub inherited_model: Option<&'a str>,
    /// The catalog entry the chat runs; `None` when no catalog lists it.
    pub running: Option<&'a AdapterModel>,
    pub requested_mode: ExecutionMode,
    /// What the CLI reports it runs; `None` when it reports nothing.
    pub effective_mode: Option<PermissionMode>,
    pub plan_mode: bool,
    pub tuning: &'a ResolvedTuning,
}

pub fn build_options(inputs: &ConfigInputs<'_>) -> Vec<SessionConfigOption> {
    let mut options = vec![model::model_option(inputs)];
    if let Some(running) = inputs.running {
        options.extend(effort_option(running, inputs.tuning));
        options.extend(feature_options(running, inputs.tuning));
    }
    options.push(mode_option(inputs));
    if inputs.capabilities.plan_mode {
        options.push(plan_option(inputs));
    }
    options
}

fn effort_option(model: &AdapterModel, tuning: &ResolvedTuning) -> Option<SessionConfigOption> {
    let supported = model.supported_efforts.as_deref().unwrap_or_default();
    if supported.is_empty() {
        return None;
    }
    let mut levels: Vec<EffortLevel> = if tuning.ultracode {
        vec![EffortLevel::Xhigh]
    } else {
        supported.to_vec()
    };
    if let Some(effort) = tuning.effort.filter(|e| !levels.contains(e)) {
        levels.push(effort);
    }
    levels.sort();
    levels.dedup();
    let mut values: Vec<SelectValue> = levels
        .iter()
        .map(|e| value(e.as_str(), effort_label(*e)))
        .collect();
    if !tuning.ultracode {
        values.insert(0, value(PROVIDER_DEFAULT, "Provider default"));
    }
    let current = tuning
        .effort
        .map_or(PROVIDER_DEFAULT, EffortLevel::as_str)
        .to_string();
    Some(select(
        ids::EFFORT,
        "Effort",
        "thought_level",
        current,
        values,
    ))
}

fn feature_options(model: &AdapterModel, tuning: &ResolvedTuning) -> Vec<SessionConfigOption> {
    let features = [
        (
            model.supports_fast,
            ids::FAST,
            "Fast mode",
            "speed",
            tuning.fast,
        ),
        (
            model.supports_ultracode,
            ids::ULTRACODE,
            "Ultracode",
            "model_config",
            tuning.ultracode,
        ),
        (
            model.supports_adaptive_thinking,
            ids::ADAPTIVE_THINKING,
            "Adaptive thinking",
            "model_config",
            tuning.adaptive_thinking,
        ),
    ];
    features
        .into_iter()
        .filter(|(capable, ..)| *capable == Some(true))
        .map(|(_, id, name, category, on)| SessionConfigOption {
            config_id: id.into(),
            name: name.into(),
            description: None,
            category: Some(category.into()),
            kind: ConfigKind::Boolean { current_value: on },
            meta: None,
        })
        .collect()
}

/// Least to most permissive, as the composer lists them.
const MODES: [(ExecutionMode, &str); 4] = [
    (ExecutionMode::Default, "Interactive"),
    (ExecutionMode::AcceptEdits, "Auto-Edits"),
    (ExecutionMode::Auto, "Auto"),
    (ExecutionMode::Yolo, "Unattended"),
];

/// The mode the CLI reports wins over the one Mainframe asked for; plan
/// mode has its own option.
fn mode_option(inputs: &ConfigInputs<'_>) -> SessionConfigOption {
    let reported = inputs.effective_mode.and_then(execution_mode);
    let requested = inputs.capabilities.supported_mode(inputs.requested_mode);
    let current = reported.unwrap_or(requested);
    let values = MODES
        .iter()
        .filter(|(mode, _)| {
            *mode == current
                || match mode {
                    ExecutionMode::Auto => inputs.capabilities.auto_mode,
                    ExecutionMode::Yolo => !inputs.capabilities.no_unattended,
                    _ => true,
                }
        })
        .map(|(mode, name)| value(mode.as_str(), name))
        .collect();
    let mut option = select(
        ids::MODE,
        "Permissions",
        "mode",
        current.as_str().into(),
        values,
    );
    if current != inputs.requested_mode {
        option.meta = Some(
            json!({ MAINFRAME_META_NAMESPACE: { "requested": inputs.requested_mode.as_str() } }),
        );
    }
    option
}

fn plan_option(inputs: &ConfigInputs<'_>) -> SessionConfigOption {
    let planning = inputs
        .effective_mode
        .map_or(inputs.plan_mode, |mode| mode == PermissionMode::Plan);
    SessionConfigOption {
        config_id: ids::PLAN.into(),
        name: "Plan mode".into(),
        description: Some("Plan before making changes".into()),
        category: Some("mode".into()),
        kind: ConfigKind::Boolean {
            current_value: planning,
        },
        meta: None,
    }
}

fn execution_mode(mode: PermissionMode) -> Option<ExecutionMode> {
    match mode {
        PermissionMode::Default => Some(ExecutionMode::Default),
        PermissionMode::AcceptEdits => Some(ExecutionMode::AcceptEdits),
        PermissionMode::Auto => Some(ExecutionMode::Auto),
        PermissionMode::Yolo => Some(ExecutionMode::Yolo),
        PermissionMode::Plan => None,
    }
}

fn effort_label(effort: EffortLevel) -> &'static str {
    match effort {
        EffortLevel::None => "None",
        EffortLevel::Minimal => "Minimal",
        EffortLevel::Low => "Low",
        EffortLevel::Medium => "Medium",
        EffortLevel::High => "High",
        EffortLevel::Xhigh => "Extra-high",
        EffortLevel::Max => "Maximum",
        EffortLevel::Ultra => "Ultra",
    }
}

fn value(id: &str, name: &str) -> SelectValue {
    SelectValue {
        value: id.into(),
        name: name.into(),
        description: None,
        meta: None,
    }
}

fn select(
    id: &str,
    name: &str,
    category: &str,
    current_value: String,
    values: Vec<SelectValue>,
) -> SessionConfigOption {
    select_from(
        id,
        name,
        category,
        current_value,
        SelectOptions::Flat(values),
    )
}

fn select_from(
    id: &str,
    name: &str,
    category: &str,
    current_value: String,
    options: SelectOptions,
) -> SessionConfigOption {
    SessionConfigOption {
        config_id: id.into(),
        name: name.into(),
        description: None,
        category: Some(category.into()),
        kind: ConfigKind::Select {
            current_value,
            options,
        },
        meta: None,
    }
}

#[cfg(test)]
#[path = "session_config_tests.rs"]
mod tests;
