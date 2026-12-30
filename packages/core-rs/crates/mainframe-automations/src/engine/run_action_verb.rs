//! Run_action verb: renders every ChipText param into one joined string
//! (literal substitution) EXCEPT run_command's `script`, which keeps chip
//! boundaries as raw `{literal}|{chip}` parts so per-chip env-var
//! injection applies.

use std::sync::Arc;

use serde_json::{Map, Value};

use crate::actions::{ActionCtx, ActionError, ActionOutputs, ActionRegistry, known_manifest};
use crate::credentials::{Credentials, RefreshingCredentialStore};
use crate::domain::scoped_walk::agents_before;
use crate::domain::{ChipPart, ChipText, RunActionStep};
use crate::ports::{FileGuard, ProjectRegistry};
use crate::store::{AutomationCheckpoint, AutomationStore, RunStore};
use crate::tokens::{NameMap, Scope, render};

use super::{StepOutcome, VerbContext};

const MISSING_TOKEN: &str =
    "The token for this step is missing. Open the step and connect it again.";

pub struct RunActionVerb {
    registry: Arc<ActionRegistry>,
    /// Wraps the raw store with expiry-refresh — the only consumer that
    /// needs it (a step is where an expired GitHub App token would 401).
    pub(super) credentials: Arc<RefreshingCredentialStore>,
    projects: Arc<dyn ProjectRegistry>,
    files: Arc<dyn FileGuard>,
    pub(super) runs: RunStore,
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
                    tracing::warn!(label, "the token a step names is not stored");
                    return StepOutcome::Failed {
                        error: MISSING_TOKEN.to_string(),
                    };
                }
                Err(err) => {
                    return StepOutcome::Failed {
                        error: err.to_string(),
                    };
                }
            },
        };

        let (project_root, worktree_path) = match self.resolve_folders(step, &ctx).await {
            Ok(folders) => folders,
            Err(error) => return StepOutcome::Failed { error },
        };
        let input = build_action_input(step, ctx.scope, ctx.names);
        let action_ctx = ActionCtx {
            creds,
            credential_label,
            idempotency_key: format!("{}:{}", ctx.run_id, ctx.step_ref),
            project_root,
            worktree_path,
            files: self.files.clone(),
        };

        let result = action.execute(&input, &action_ctx).await;
        let used = action_ctx.creds.as_ref();
        self.settle(step, result, used, &ctx).await
    }

    async fn settle(
        &self,
        step: &RunActionStep,
        result: Result<ActionOutputs, ActionError>,
        used: Option<&Credentials>,
        ctx: &VerbContext<'_>,
    ) -> StepOutcome {
        match result {
            Ok(outputs) => {
                let outputs: Map<String, Value> = outputs
                    .into_iter()
                    .map(|(name, value)| (name, value.to_json()))
                    .collect();
                if let Some(masked) = self.masked_outputs(&outputs, used, ctx.run_id).await {
                    self.stamp(ctx, move |entry| entry.masked_outputs = Some(masked))
                        .await;
                }
                StepOutcome::Completed { outputs }
            }
            Err(err) => StepOutcome::Failed {
                error: self.keep_sent(step, &err.0, used, ctx).await,
            },
        }
    }

    /// The root of the automation's project, if it has one, and the worktree
    /// when the step runs in one.
    async fn resolve_folders(
        &self,
        step: &RunActionStep,
        ctx: &VerbContext<'_>,
    ) -> Result<(Option<String>, Option<String>), String> {
        let run = self
            .runs
            .get_run(ctx.run_id)
            .await
            .map_err(|err| err.to_string())?
            .ok_or_else(|| "automation run not found".to_string())?;
        let automation = self
            .automations
            .get(&run.automation_id)
            .await
            .map_err(|err| err.to_string())?
            .ok_or_else(|| "automation not found".to_string())?;
        let project_root = match automation.project_id.as_deref() {
            Some(id) => {
                let root = self.projects.resolve_project_root(id).await;
                Some(root.map_err(|err| err.to_string())?)
            }
            None => None,
        };
        let worktree = if runs_in_worktree(step) {
            self.agent_worktree(&run.checkpoint, step, ctx.step_ref)
                .await?
        } else {
            None
        };
        Ok((project_root, worktree))
    }

    /// The worktree of the nearest earlier agent step that worked in one.
    async fn agent_worktree(
        &self,
        checkpoint: &AutomationCheckpoint,
        step: &RunActionStep,
        step_ref: &str,
    ) -> Result<Option<String>, String> {
        let suffix = step_ref.strip_prefix(step.id.as_str()).unwrap_or_default();
        let agents = agents_before(&checkpoint.definition.steps, &step.id);
        for agent in agents.iter().rev() {
            let Some(chat_id) = agent_chat(checkpoint, agent, suffix) else {
                continue;
            };
            let worktree = self
                .projects
                .chat_worktree(chat_id)
                .await
                .map_err(|err| err.to_string())?;
            if worktree.is_some() {
                return Ok(worktree);
            }
        }
        Ok(None)
    }
}

fn runs_in_worktree(step: &RunActionStep) -> bool {
    matches!(
        step.params.get("runIn").map(Vec::as_slice),
        Some([ChipPart::Text(folder)]) if folder == "worktree"
    )
}

/// The chat `agent` started in this iteration, or in the closest one around it.
fn agent_chat<'c>(
    checkpoint: &'c AutomationCheckpoint,
    agent: &str,
    mut suffix: &str,
) -> Option<&'c str> {
    loop {
        if let Some(entry) = checkpoint.steps.get(&format!("{agent}{suffix}")) {
            return entry.chat_id.as_deref();
        }
        suffix = suffix.rsplit_once('#')?.0;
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
