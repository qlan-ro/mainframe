//! Computer Use by the model the person chose: a child chat works on one goal
//! in the app, with the approval of the chat that gave it.

use mainframe_computer::{GoalOver, Provider};
use mainframe_types::adapter::EffortLevel;
use mainframe_types::orchestration::{DelegatedTask, TaskRole};
use mainframe_types::settings::{COMPUTER_USE_ADAPTERS, ComputerModel};
use mainframe_types::sync::LockExt as _;

use crate::calls::CallCtx;
use crate::errors::{PortError, ToolError};
use crate::outcome::interrupted_outcome;
use crate::ports::{AdapterView, ChatView};
use crate::service::OrchestrationService;
use crate::tools::Tool;

/// What works on a goal.
#[derive(Debug)]
pub(crate) struct Driver {
    pub provider: Provider,
    /// The chat's own, when that is another one: it reads the account.
    pub reports_to: Option<Provider>,
    /// `None` runs the chat's own provider and model.
    pub chosen: Option<ComputerModel>,
}

impl Driver {
    pub(crate) fn effort(&self) -> Option<&'static str> {
        let effort = self.chosen.as_ref()?.effort;
        effort.map(EffortLevel::as_str)
    }
}

/// `chosen` without what its model no longer supports, or why it can't run.
fn usable(mut chosen: ComputerModel, adapters: &[AdapterView]) -> Result<Driver, String> {
    let adapter = adapters.iter().find(|a| a.id == chosen.adapter_id);
    let id = chosen.adapter_id.as_str();
    let Some(adapter) = adapter.filter(|_| COMPUTER_USE_ADAPTERS.contains(&id)) else {
        return Err(format!("{id} isn’t available"));
    };
    if !adapter.installed || !adapter.available {
        return Err(format!("{} isn’t available", adapter.name));
    }
    let model = adapter.models.iter().find(|m| m.id == chosen.model);
    if model.is_none() && !adapter.models.is_empty() {
        return Err(format!("{} doesn’t offer {}", adapter.name, chosen.model));
    }
    let efforts = model.and_then(|m| m.supported_efforts.as_deref());
    chosen.effort = chosen
        .effort
        .filter(|effort| efforts.is_some_and(|all| all.contains(effort)));
    chosen.fast &= model.is_some_and(|m| m.supports_fast == Some(true));
    Ok(Driver {
        provider: receiver(adapter, Some(&chosen.model)),
        reports_to: None,
        chosen: Some(chosen),
    })
}

impl OrchestrationService {
    async fn chosen_model(&self) -> Option<ComputerModel> {
        self.computer()?.model().await
    }

    /// Whether goals go to a model of the person's choice that can run now.
    pub(crate) async fn has_driver(&self) -> bool {
        match self.chosen_model().await {
            Some(chosen) => usable(chosen, &self.port.adapters().await).is_ok(),
            None => false,
        }
    }

    /// The chosen model, or `chat`'s own when none is chosen or it can't run.
    /// The chat is told of the latter once.
    pub(crate) async fn driver_for(&self, chat: &ChatView) -> Driver {
        let adapters = self.port.adapters().await;
        let own = provider_of(chat, &adapters);
        match self.usable_choice(&chat.id, &adapters).await {
            Some(chosen) => Driver {
                reports_to: Some(own).filter(|own| *own != chosen.provider),
                ..chosen
            },
            None => Driver {
                provider: own,
                reports_to: None,
                chosen: None,
            },
        }
    }

    /// The provider of a chat that looks itself, which it also does when the
    /// chosen model can't run.
    pub(crate) async fn own_provider(&self, chat: &ChatView) -> Provider {
        let adapters = self.port.adapters().await;
        if !chat.temporary {
            self.usable_choice(&chat.id, &adapters).await;
        }
        provider_of(chat, &adapters)
    }

    async fn usable_choice(&self, chat_id: &str, adapters: &[AdapterView]) -> Option<Driver> {
        let chosen = self.chosen_model().await?;
        usable(chosen.clone(), adapters)
            .map_err(|why| self.tell_fallback(chat_id, chosen, &why))
            .ok()
    }

    fn tell_fallback(&self, chat_id: &str, chosen: ComputerModel, why: &str) {
        let told = (chat_id.to_owned(), chosen);
        if self.told_fallbacks.lock_recover().insert(told) {
            tracing::warn!(chat_id, why, "the chosen Computer Use model can't run");
            let text = format!(
                "Computer Use runs on this chat’s own model, because {why}. You can choose \
                 another one in Settings, Computer Use."
            );
            self.port.notice(chat_id, &text);
        }
    }

    /// The task of a chat that works on a Computer Use goal, also once it ended.
    pub(crate) async fn goal_of(&self, chat_id: &str) -> Result<Option<DelegatedTask>, PortError> {
        let task = self.tasks.by_child(chat_id).await?;
        Ok(task.filter(|task| task.role == TaskRole::Computer))
    }

    /// Whether `chat_id` works on a goal, or `unread` when that can't be read.
    pub(crate) async fn works_on_goal(&self, chat_id: &str, unread: bool) -> bool {
        match self.goal_of(chat_id).await {
            Ok(task) => task.is_some(),
            Err(error) => {
                tracing::warn!(chat_id, %error, "could not read a chat's Computer Use goal");
                unread
            }
        }
    }

    /// A chat that works on a goal has the two tools for it and no others, so
    /// it can't delegate, ask for an app or reach other chats.
    pub(crate) async fn refuse_beyond_goal(
        &self,
        ctx: &CallCtx,
        tool: Tool,
    ) -> Result<(), ToolError> {
        if !tool.serves_goal() && self.goal_of(&ctx.caller.chat_id).await?.is_some() {
            return Err(ToolError::invalid(
                "This chat works on one goal in one app, so it only has computer_observe and \
                 computer_act. Report back what else is needed.",
            ));
        }
        Ok(())
    }

    pub(crate) async fn refuse_second_goal(&self, chat: &ChatView) -> Result<(), ToolError> {
        let tasks = self.tasks.by_parent(&chat.id, u32::MAX).await?;
        let open = |t: &&DelegatedTask| t.role == TaskRole::Computer && !t.status.is_terminal();
        match tasks.iter().find(open) {
            Some(task) => Err(ToolError::invalid(format!(
                "Task {} still works on a goal of this chat. Wait for its result, or end it with \
                 task_cancel.",
                task.id
            ))),
            None => Ok(()),
        }
    }

    /// Ends the child of a goal that lost its approval. It already can't touch
    /// the app.
    pub(crate) async fn end_goal(&self, over: GoalOver) {
        let task = match self.goal_of(&over.child).await {
            Ok(Some(task)) => task,
            // Deleted with its parent.
            Ok(None) => return self.halt(&over.child).await,
            Err(error) => {
                tracing::error!(chat_id = over.child, %error, "could not end a Computer Use goal");
                return self.halt(&over.child).await;
            }
        };
        if over.cancelled {
            self.cancel_task(task, Some(over.why.to_owned())).await;
        } else if let Err(error) = self.interrupt_goal(task, over.why).await {
            tracing::warn!(chat_id = over.child, %error, "could not record the end of a goal");
            self.halt(&over.child).await;
        }
    }

    /// The parent hears why, with what the child said last.
    async fn interrupt_goal(&self, task: DelegatedTask, why: &str) -> Result<(), ToolError> {
        let mut outcome =
            interrupted_outcome(&self.port.messages(&task.child_chat_id).await, "task");
        outcome.error = Some(why.to_owned());
        let task = {
            let guard = self.task_lock.lock().await;
            let task = self.find_task(&task.id).await?;
            if task.status.is_terminal() {
                return Ok(());
            }
            self.finalize(&guard, task, outcome).await?
        };
        self.halt(&task.child_chat_id).await;
        self.try_flush(&task.parent_chat_id).await;
        Ok(())
    }

    async fn halt(&self, child: &str) {
        self.begin_stop(child).await;
        let _ = /* expected */ self.port.interrupt(child).await;
    }
}

fn provider_of(chat: &ChatView, adapters: &[AdapterView]) -> Provider {
    match adapters.iter().find(|a| a.id == chat.adapter_id) {
        Some(adapter) => receiver(adapter, chat.model.as_deref()),
        None => Provider::new(&chat.adapter_id, &chat.adapter_id),
    }
}

/// Who gets what `model` sees: an endpoint the person added carries its own
/// name, as in the model picker.
fn receiver(adapter: &AdapterView, model: Option<&str>) -> Provider {
    let model = adapter.models.iter().find(|m| Some(m.id.as_str()) == model);
    let endpoint = model.and_then(|m| m.group.as_ref());
    Provider::new(&adapter.id, endpoint.unwrap_or(&adapter.name))
}
