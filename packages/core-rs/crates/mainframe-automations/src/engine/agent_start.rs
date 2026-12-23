//! Starting an ask_agent chat: the request, then the park that makes the wait
//! durable. It runs apart from the walk, so a cancel can never drop it half way.

use std::sync::Arc;

use crate::domain::AskAgentStep;
use crate::error::StoreError;
use crate::ports::{AgentRequest, WorktreeRequest};
use crate::store::{StepKind, StepStatus, StepTransition, epoch_ms_now};
use crate::tokens::render;

use super::agent::{AgentVerb, WaitKey};
use super::expects::build_output_contract;
use super::{StepOutcome, VerbContext};

/// One chat start, owned so it can outlive the walk that asked for it.
pub(crate) struct ChatStart {
    request: AgentRequest,
    key: WaitKey,
    step_id: String,
    timeout_minutes: Option<u32>,
}

impl ChatStart {
    pub(crate) fn new(step: &AskAgentStep, ctx: &VerbContext<'_>) -> Self {
        Self {
            request: build_request(step, ctx),
            key: WaitKey {
                run_id: ctx.run_id.to_string(),
                step_ref: ctx.step_ref.to_string(),
            },
            step_id: step.id.clone(),
            timeout_minutes: step.timeout_minutes,
        }
    }
}

impl AgentVerb {
    /// Starts the chat, then parks the entry with its chatId stamped before the
    /// watch exists, so a completion can never race a still-`running` entry.
    /// The walk's own wait commit afterwards is a guarded no-op re-park
    /// (`AutomationCheckpoint::park_step`).
    pub(crate) async fn start_chat(self: &Arc<Self>, start: ChatStart) -> StepOutcome {
        let ChatStart {
            request,
            key,
            step_id,
            timeout_minutes,
        } = start;
        let chat_id = match self.port.start(request).await {
            Ok(handle) => handle.chat_id,
            Err(err) => {
                return StepOutcome::Failed {
                    error: err.to_string(),
                };
            }
        };
        let wake_at = timeout_minutes.map(|minutes| epoch_ms_now() + i64::from(minutes) * 60_000);

        // Registered before the park: a cancel that lands after the park finds
        // the wait and stops the chat, one that lands before it rejects the park.
        self.register(&chat_id, key.clone());
        if let Err(err) = self.park(&key, step_id, &chat_id, wake_at).await {
            tracing::warn!(run_id = key.run_id, error = %err, "agent park rejected; cancelling chat");
            if self.remove_wait(&chat_id) {
                self.spawn_chat_cancel(chat_id);
            }
            return StepOutcome::Wait { wake_at: None };
        }
        self.spawn_watch(chat_id);
        StepOutcome::Wait { wake_at }
    }

    async fn park(
        &self,
        key: &WaitKey,
        step_id: String,
        chat_id: &str,
        wake_at: Option<i64>,
    ) -> Result<(), StoreError> {
        let (step_ref, chat_id) = (key.step_ref.clone(), chat_id.to_string());
        self.store
            .patch_checkpoint(&key.run_id, move |cp| {
                cp.set_step(
                    &step_ref,
                    &step_id,
                    StepKind::AskAgent,
                    StepTransition {
                        status: StepStatus::Waiting,
                        outputs: None,
                        error: None,
                        wake_at,
                    },
                );
                if let Some(entry) = cp.steps.get_mut(&step_ref) {
                    entry.chat_id = Some(chat_id);
                }
                // A sibling branch may still be waiting on an earlier
                // deadline — recompute the run-level min instead of
                // overwriting it with this entry's own.
                cp.recompute_wake_at();
            })
            .await?;
        Ok(())
    }
}

fn build_request(step: &AskAgentStep, ctx: &VerbContext<'_>) -> AgentRequest {
    let expects = step.expects.clone().unwrap_or_default();
    let mut prompt = render(&step.prompt, ctx.scope, ctx.names);
    if !expects.is_empty() {
        // The output contract rides the first prompt.
        prompt.push_str(&build_output_contract(&expects));
    }
    AgentRequest {
        prompt,
        adapter_id: step
            .adapter_id
            .clone()
            .unwrap_or_else(|| "claude".to_string()),
        model: step.model.clone(),
        permission_mode: step.permission_mode.clone(),
        project_id: step.project_id.clone(),
        run_id: ctx.run_id.to_string(),
        worktree: step.worktree.as_ref().map(|worktree| WorktreeRequest {
            base_branch: worktree.base_branch.clone(),
            branch_name: render(&worktree.branch_name, ctx.scope, ctx.names),
        }),
        auto_approve: step.auto_approve.clone(),
        timeout_minutes: step.timeout_minutes,
        expects,
        attachments: step.attachments.clone().unwrap_or_default(),
    }
}
