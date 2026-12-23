//! Run_action verb: renders every ChipText param into one joined string
//! (literal substitution) EXCEPT run_command's `script`, which keeps chip
//! boundaries as raw `{literal}|{chip}` parts so per-chip env-var
//! injection applies.

use std::sync::Arc;

use serde_json::{Map, Value};

use crate::actions::{ActionCtx, ActionRegistry, known_manifest};
use crate::credentials::RefreshingCredentialStore;
use crate::domain::{ChipPart, ChipText, RunActionStep};
use crate::ports::{FileGuard, ProjectRegistry};
use crate::store::{AutomationStore, RunStore};
use crate::tokens::{NameMap, Scope, render};

use super::{StepOutcome, VerbContext};

pub struct RunActionVerb {
    registry: Arc<ActionRegistry>,
    /// Wraps the raw store with expiry-refresh — the only consumer that
    /// needs it (a step is where an expired GitHub App token would 401).
    credentials: Arc<RefreshingCredentialStore>,
    projects: Arc<dyn ProjectRegistry>,
    files: Arc<dyn FileGuard>,
    runs: RunStore,
    automations: AutomationStore,
}

impl RunActionVerb {
    pub fn new(
        registry: Arc<ActionRegistry>,
        credentials: Arc<RefreshingCredentialStore>,
        projects: Arc<dyn ProjectRegistry>,
        files: Arc<dyn FileGuard>,
        runs: RunStore,
        automations: AutomationStore,
    ) -> Self {
        Self {
            registry,
            credentials,
            projects,
            files,
            runs,
            automations,
        }
    }

    pub async fn execute(&self, step: &RunActionStep, ctx: VerbContext<'_>) -> StepOutcome {
        let action = match self.registry.resolve(&step.action_id) {
            Ok(action) => action,
            Err(err) => return StepOutcome::Failed { error: err.0 },
        };

        // A step saved before an action required auth carries no `credential`
        // label (e.g. GitHub steps from before the REST migration, which
        // shipped with `auth: none`). Falling back to the action's own hint
        // lets such a step resolve against the well-known label instead of
        // running unauthenticated and failing with a vague 401.
        let credential_label = step
            .credential
            .clone()
            .or_else(|| action.manifest().credential_label_hint.map(str::to_string));

        let creds = match &credential_label {
            None => None,
            Some(label) => match self.credentials.get(label).await {
                Ok(Some(creds)) => Some(creds),
                Ok(None) => {
                    return StepOutcome::Failed {
                        error: format!(
                            "credential '{label}' not found — add it via PUT /api/automation-credentials/{label}"
                        ),
                    };
                }
                Err(err) => {
                    return StepOutcome::Failed {
                        error: err.to_string(),
                    };
                }
            },
        };

        let project_root = match self.resolve_project_root(ctx.run_id).await {
            Ok(root) => root,
            Err(error) => return StepOutcome::Failed { error },
        };
        let input = build_action_input(step, ctx.scope, ctx.names);
        let action_ctx = ActionCtx {
            creds,
            credential_label,
            idempotency_key: format!("{}:{}", ctx.run_id, ctx.step_ref),
            project_root,
            // Nothing populates run-in `worktree` yet; run_command fails
            // loudly.
            worktree_path: None,
            files: self.files.clone(),
        };

        match action.execute(&input, &action_ctx).await {
            Ok(outputs) => StepOutcome::Completed {
                outputs: outputs
                    .into_iter()
                    .map(|(name, value)| (name, value.to_json()))
                    .collect(),
            },
            Err(err) => StepOutcome::Failed { error: err.0 },
        }
    }

    /// Resolves the project root: run → automation → its project.
    async fn resolve_project_root(&self, run_id: &str) -> Result<String, String> {
        let run = self
            .runs
            .get_run(run_id)
            .await
            .map_err(|err| err.to_string())?
            .ok_or_else(|| "automation run not found".to_string())?;
        let automation = self
            .automations
            .get(&run.automation_id)
            .await
            .map_err(|err| err.to_string())?
            .ok_or_else(|| "automation not found".to_string())?;
        let project_id = automation.project_id;
        self.projects
            .resolve_project_root(project_id.as_deref())
            .await
            .map_err(|err| err.to_string())
    }
}

/// Every param renders to one string; run_command's `script` keeps chip
/// boundaries. `outputAs` is merged only for the two actions that
/// declare it — injecting it into every action would corrupt e.g.
/// notion.add_row's catchall property schema.
pub(crate) fn build_action_input(
    step: &RunActionStep,
    scope: &Scope<'_>,
    names: &NameMap,
) -> Value {
    let mut input = Map::new();
    for (key, chip_text) in &step.params {
        let value = if step.action_id == "run_command" && key == "script" {
            script_parts(chip_text, scope)
        } else {
            Value::String(render(chip_text, scope, names))
        };
        input.insert(key.clone(), value);
    }
    if let Some(output_as) = step.output_as
        && known_manifest(&step.action_id).is_some_and(|manifest| manifest.has_output_as)
        && let Ok(value) = serde_json::to_value(output_as)
    {
        input.insert("outputAs".to_string(), value);
    }
    Value::Object(input)
}

/// Each token part becomes its own `{chip}` entry — never spliced into a
/// shared string with literal text. Unset tokens render empty.
fn script_parts(chip_text: &ChipText, scope: &Scope<'_>) -> Value {
    Value::Array(
        chip_text
            .iter()
            .map(|part| match part {
                ChipPart::Text(literal) => serde_json::json!({ "literal": literal }),
                ChipPart::Token { token } => {
                    let chip = scope
                        .resolve(token)
                        .map(|value| value.coerce_to_string())
                        .unwrap_or_default();
                    serde_json::json!({ "chip": chip })
                }
            })
            .collect(),
    )
}
