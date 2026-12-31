//! Starting an ask_agent chat: the request, then the park that makes the wait
//! durable. It runs apart from the walk, so a cancel can never drop it half way.

use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::watch;

use crate::domain::AskAgentStep;
use crate::error::StoreError;
use crate::ports::{AgentRequest, AgentStartError, WorktreeRequest};
use crate::store::{StepKind, StepStatus, StepTransition, epoch_ms_now};
use crate::tokens::render;

use super::agent::{AgentVerb, WaitKey};
use super::expects::build_output_contract;
use super::report_note::report_note;
use super::{StepOutcome, VerbContext};

/// How many chats are starting right now, per run.
#[derive(Clone, Default)]
pub(crate) struct ChatStarts(watch::Sender<HashMap<String, usize>>);

pub(crate) struct Starting(ChatStarts, String);

impl ChatStarts {
    pub(crate) fn begin(&self, run_id: &str) -> Starting {
        self.0
            .send_modify(|runs| *runs.entry(run_id.to_string()).or_default() += 1);
        Starting(self.clone(), run_id.to_string())
    }

    pub(crate) async fn settled(&self, run_id: &str) {
        let mut runs = self.0.subscribe();
        if runs
            .wait_for(|runs| !runs.contains_key(run_id))
            .await
            .is_err()
        {
            tracing::error!(run_id, "chat start tracking ended early");
        }
    }
}

impl Drop for Starting {
    fn drop(&mut self) {
        self.0.0.send_modify(|runs| {
            if let Some(count) = runs.get_mut(&self.1) {
                *count -= 1;
                if *count == 0 {
                    runs.remove(&self.1);
                }
            }
        });
    }
}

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
            mut request,
            key,
            step_id,
            timeout_minutes,
        } = start;
        match report_note(&self.store, &key.run_id).await {
            Ok(note) => request.prompt.push_str(&note),
            Err(err) => {
                tracing::warn!(run_id = key.run_id, error = %err, "failed to read what the last run said")
            }
        }
        let chat_id = match self.port.start(request).await {
            Ok(handle) => handle.chat_id,
            Err(AgentStartError::Held) => return StepOutcome::Held,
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
            return match err {
                StoreError::TerminalRun { .. } => StepOutcome::Wait { wake_at: None },
                err => StepOutcome::Failed {
                    error: err.to_string(),
                },
            };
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
    }
}
