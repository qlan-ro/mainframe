//! `HandoffProposals` over the project bot store: only a project's current
//! Home proposes, only to a private specialist, only while the project's
//! delegation asks first, and only a record is made. The member decides in Home.

use std::sync::Arc;

use mainframe_chat::chat_manager::ChatManager;
use mainframe_db::{DbError, ProjectBotsRepository};
use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{
    BoxFuture, HandoffProposals, HandoffRequest, ProposedHandoff,
};
use mainframe_types::project_bots::{BotDelegation, ProjectBot};

use crate::db::Db;

/// bots.md's trial limit of four handoffs per turn, held across turns
/// until the member decides.
const MAX_PENDING: i64 = 4;

/// Only the app knows which bots run on another worker, and names them in the coordinator's context.
const ELSEWHERE: &str = "A proposal can't reach a bot on another worker, so nothing was sent. \
    If the bot runs on one, tell the user where, and that they can ask it here with @ and its name.";

pub struct DbHandoffs {
    chats: Arc<ChatManager>,
    db: Db,
}

impl DbHandoffs {
    pub fn new(chats: Arc<ChatManager>, db: Db) -> Self {
        Self { chats, db }
    }
}

fn refuse(message: String) -> PortError {
    PortError::Public(ToolError::invalid(message))
}

fn internal(error: DbError) -> PortError {
    PortError::Internal(format!("handoff proposal: {error}"))
}

fn pick(bots: Vec<ProjectBot>, name: &str) -> Result<ProjectBot, String> {
    let specialists: Vec<ProjectBot> = bots.into_iter().filter(|b| !b.coordinator).collect();
    if let Some(bot) = specialists
        .iter()
        .find(|b| b.id == name || b.name.eq_ignore_ascii_case(name))
    {
        return Ok(bot.clone());
    }
    if specialists.is_empty() {
        return Err(format!(
            "This project has no private specialists on this worker. {ELSEWHERE}"
        ));
    }
    let names: Vec<&str> = specialists.iter().map(|b| b.name.as_str()).collect();
    Err(format!(
        "No private specialist named {name} runs on this worker. Choose one of: {}. {ELSEWHERE}",
        names.join(", ")
    ))
}

/// Records what the coordinator asks for, or says why it can't. A new proposal
/// comes with the sentence that tells the user about it; a repeated one doesn't.
fn record(
    bots: &ProjectBotsRepository,
    request: &HandoffRequest,
) -> Result<Result<(ProposedHandoff, Option<String>), String>, DbError> {
    let home = &request.home_chat_id;
    let Some(project) = bots.home_project(home)? else {
        return Ok(Err(
            "Only the coordinator in a project's Home can propose a handoff.".into(),
        ));
    };
    let listed = bots.directory(&project)?.bots;
    let coordinator = listed.iter().find(|b| b.coordinator);
    let coordinator = coordinator.map(|b| b.name.clone()).unwrap_or_default();
    let bot = match pick(listed, &request.specialist) {
        Ok(bot) => bot,
        Err(message) => return Ok(Err(message)),
    };
    if bots.delegation(&project)? == BotDelegation::Manual {
        return Ok(Err(format!(
            "Delegation is set to Manual in this project, so it takes no proposals. Nothing was \
             sent. The user can ask {} directly.",
            bot.name
        )));
    }
    let waiting = bots.pending_handoffs(home)?;
    if waiting >= MAX_PENDING {
        return Ok(Err(
            "Four proposals already wait for the user. Wait for a decision before proposing \
             another."
                .into(),
        ));
    }
    let proposal = bots.propose_handoff(home, &bot.id, &request.question)?;
    let is_new = bots.pending_handoffs(home)? > waiting;
    let ask = is_new.then(|| format!("{coordinator} proposes asking {}", proposal.name));
    let proposed = ProposedHandoff {
        id: proposal.id,
        specialist: proposal.name,
    };
    Ok(Ok((proposed, ask)))
}

impl HandoffProposals for DbHandoffs {
    fn is_home(&self, chat_id: &str) -> BoxFuture<'_, Result<bool, PortError>> {
        let chat_id = chat_id.to_owned();
        Box::pin(async move {
            let project = self
                .db
                .call(move |db| db.project_bots.home_project(&chat_id))
                .await
                .map_err(internal)?;
            Ok(project.is_some())
        })
    }

    fn propose(
        &self,
        request: HandoffRequest,
    ) -> BoxFuture<'_, Result<ProposedHandoff, PortError>> {
        Box::pin(async move {
            let home = request.home_chat_id.clone();
            let outcome = self.db.call(move |db| record(&db.project_bots, &request));
            let outcome = outcome.await.map_err(internal)?;
            let (proposed, ask) = outcome.map_err(refuse)?;
            if let Some(ask) = ask {
                self.chats
                    .announce_decision(&home, "handoff_propose", "Proposal waiting", ask);
            }
            Ok(proposed)
        })
    }
}
