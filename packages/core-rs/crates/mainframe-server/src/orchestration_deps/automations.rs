//! `AssistantAutomations` over the automations engine: an assistant reads the automations it may
//! work with and records what it proposes. The person decides on the card
//! (`routes/assistant_automations`), which carries it out.

use std::sync::Arc;

use mainframe_automations::{AutomationSummary, AutomationsEngine, EngineError};
use mainframe_chat::chat_manager::ChatManager;
use mainframe_db::assistant_automations::{self as store, NewProposal};
use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{
    AssistantAutomations, AutomationRequest, AutomationView, BoxFuture, ProposedAutomation,
};
use mainframe_types::automation::{
    AutomationProposalAction as Action, AutomationProposalStatus as Status,
};
use mainframe_types::chat::NO_PROJECT_ID;

use crate::db::Db;

mod shape;
use shape::{changed, input_of, new_automation, view};

/// As for handoffs: enough for one request, and no pile of cards.
const MAX_WAITING: i64 = 4;

/// Recording a proposal withdraws the one before it, so it takes turns with the person's decisions.
pub(crate) static DECIDING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub struct EngineAutomations {
    engine: Arc<AutomationsEngine>,
    chats: Arc<ChatManager>,
    db: Db,
}

fn refuse(message: impl Into<String>) -> PortError {
    PortError::Public(ToolError::invalid(message))
}

fn internal(error: impl std::fmt::Display) -> PortError {
    PortError::Internal(format!("assistant automations: {error}"))
}

fn engine_error(error: EngineError) -> PortError {
    match error {
        EngineError::Validation { .. } => refuse(error.to_string()),
        other => internal(other),
    }
}

fn title(action: Action, name: &str) -> String {
    match action {
        Action::Create => format!("New automation: {name}"),
        Action::Change => format!("Change {name}"),
        Action::TurnOn => format!("Turn on {name}"),
        Action::TurnOff => format!("Turn off {name}"),
        Action::Delete => format!("Delete {name}"),
    }
}

impl EngineAutomations {
    pub fn new(engine: Arc<AutomationsEngine>, chats: Arc<ChatManager>, db: Db) -> Self {
        Self { engine, chats, db }
    }

    /// The assistant's project; the personal assistant works in all of them.
    async fn project(&self, chat_id: &str) -> Result<Option<String>, PortError> {
        let id = chat_id.to_owned();
        let project = self.db.call(move |db| db.project_bots.home_project(&id));
        let project = project.await.map_err(internal)?;
        let project = project.ok_or_else(|| refuse("Only an assistant can do this."))?;
        Ok(Some(project).filter(|project| project != NO_PROJECT_ID))
    }

    async fn reachable(&self, chat_id: &str) -> Result<Vec<AutomationSummary>, PortError> {
        let own = self.project(chat_id).await?;
        let mut all = self.engine.list().await.map_err(engine_error)?;
        all.retain(|automation| own.is_none() || automation.project_id == own);
        Ok(all)
    }

    async fn create(&self, request: &AutomationRequest) -> Result<NewProposal, PortError> {
        let own = self.project(&request.chat_id).await?;
        let project = match (own, request.project_id.clone()) {
            (Some(own), Some(asked)) if own != asked => {
                return Err(refuse("A coordinator works only in its own project."));
            }
            (Some(own), _) => own,
            (None, Some(asked)) => {
                let id = asked.clone();
                let found = self.db.call(move |db| db.projects.get(&id));
                if found.await.map_err(internal)?.is_none() {
                    return Err(refuse(format!("No project {asked}.")));
                }
                asked
            }
            (None, None) => return Err(refuse("Say in which project it runs, with projectId.")),
        };
        let provider = self.chats.get_chat(&request.chat_id).map(|c| c.adapter_id);
        let provider = provider.ok_or_else(|| refuse("The calling chat no longer exists."))?;
        let input = new_automation(request, project, provider)?;
        self.engine.check(&input, None).map_err(engine_error)?;
        Ok(NewProposal {
            chat_id: request.chat_id.clone(),
            action: request.action,
            automation_id: nanoid::nanoid!(),
            name: input.name.clone(),
            input: Some(serde_json::to_value(&input).map_err(internal)?),
            base: None,
        })
    }

    async fn edit(&self, request: &AutomationRequest) -> Result<NewProposal, PortError> {
        let id = request.automation_id.clone().unwrap_or_default();
        let mut reachable = self.reachable(&request.chat_id).await?.into_iter();
        let automation = reachable
            .find(|automation| automation.id == id)
            .ok_or_else(|| refuse(format!("No automation {id}.")))?;
        let already = match request.action {
            Action::TurnOn => automation.enabled,
            Action::TurnOff => !automation.enabled,
            _ => false,
        };
        let before = input_of(&automation);
        let mut proposal = NewProposal {
            chat_id: request.chat_id.clone(),
            action: request.action,
            automation_id: id,
            name: automation.name.clone(),
            input: None,
            base: Some(automation.updated_at),
        };
        if request.action == Action::Change {
            let input = changed(request, before.clone())?;
            if input == before {
                return Err(refuse("It is like this already."));
            }
            self.engine
                .check(&input, Some(&before.definition))
                .map_err(engine_error)?;
            proposal.input = Some(serde_json::to_value(&input).map_err(internal)?);
        } else if already {
            return Err(refuse("It is like this already."));
        }
        Ok(proposal)
    }
}

impl AssistantAutomations for EngineAutomations {
    fn list<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Vec<AutomationView>, PortError>> {
        Box::pin(async move {
            let found = self.reachable(chat_id).await?;
            Ok(found.into_iter().map(view).collect())
        })
    }

    fn propose(
        &self,
        request: AutomationRequest,
    ) -> BoxFuture<'_, Result<ProposedAutomation, PortError>> {
        Box::pin(async move {
            let deciding = DECIDING.lock().await;
            let proposal = match request.action {
                Action::Create => self.create(&request).await?,
                _ => self.edit(&request).await?,
            };
            let recorded = self.db.call(move |db| {
                let conn = db.connection();
                let recorded = store::propose(conn, &proposal)?;
                if store::waiting(conn, &proposal.chat_id)? <= MAX_WAITING {
                    return Ok(Some(recorded));
                }
                store::decide(conn, &proposal.chat_id, &recorded.id, Status::Withdrawn)?;
                Ok(None)
            });
            let recorded = recorded.await.map_err(internal)?.ok_or_else(|| {
                refuse("Four proposals already wait for the user. Wait for a decision first.")
            })?;
            drop(deciding);
            let body = title(recorded.action, &recorded.name);
            self.chats.announce_decision(
                &request.chat_id,
                "automation_propose",
                "Confirm an automation",
                body,
            );
            Ok(ProposedAutomation {
                id: recorded.id,
                name: recorded.name,
            })
        })
    }
}
