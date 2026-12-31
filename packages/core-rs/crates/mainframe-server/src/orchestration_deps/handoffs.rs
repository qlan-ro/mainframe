//! `HandoffProposals` over the project bot store: only a project's current
//! Home proposes, only to a private specialist of the project or without one,
//! here or on another of the person's workers, only while the project's delegation asks first, and only
//! a record is made. The member decides in Home.

use std::sync::Arc;

use mainframe_chat::chat_manager::ChatManager;
use mainframe_db::{DbError, ProjectBotsRepository};
use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{
    BoxFuture, HandoffProposals, HandoffRequest, ProposedHandoff,
};
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{BotDelegation, ProjectBot, RemoteSpecialist};

use crate::db::Db;

/// bots.md's trial limit of four handoffs per turn, held across turns
/// until the member decides.
const MAX_PENDING: i64 = 4;

/// The recorded proposal, or why there is none, in words for the model. A new
/// one comes with the sentence that tells the user; a repeated one doesn't.
type Outcome = Result<(ProposedHandoff, Option<String>), String>;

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

/// The specialist a proposal is for.
enum Target {
    Here(ProjectBot),
    Elsewhere(RemoteSpecialist),
}

impl Target {
    fn name(&self) -> &str {
        match self {
            Self::Here(bot) => &bot.name,
            Self::Elsewhere(bot) => &bot.name,
        }
    }
}

/// `name` on this worker, else on the only other worker with one. `worker`
/// asks for that worker's alone.
fn pick(
    here: Vec<ProjectBot>,
    elsewhere: Vec<RemoteSpecialist>,
    name: &str,
    worker: Option<&str>,
) -> Result<Target, String> {
    let here: Vec<ProjectBot> = here.into_iter().filter(|b| !b.coordinator).collect();
    let is = |id: &str, own: &str| id == name || own.eq_ignore_ascii_case(name);
    if worker.is_none()
        && let Some(bot) = here.iter().find(|b| is(&b.id, &b.name))
    {
        return Ok(Target::Here(bot.clone()));
    }
    let mut found = elsewhere.iter().filter(|b| {
        is(&b.bot_id, &b.name) && worker.is_none_or(|w| b.worker_name.eq_ignore_ascii_case(w))
    });
    match (found.next(), found.next()) {
        (Some(bot), None) => Ok(Target::Elsewhere(bot.clone())),
        (Some(_), Some(_)) => Err(format!(
            "More than one worker has a specialist named {name}. Say which worker: {}.",
            choices(&[], &elsewhere)
        )),
        _ => Err(unknown(&here, &elsewhere, name, worker)),
    }
}

fn choices(here: &[ProjectBot], elsewhere: &[RemoteSpecialist]) -> String {
    let own = here.iter().map(|b| b.name.clone());
    let others = elsewhere
        .iter()
        .map(|b| format!("{} (worker: {})", b.name, b.worker_name));
    own.chain(others).collect::<Vec<_>>().join(", ")
}

fn unknown(
    here: &[ProjectBot],
    elsewhere: &[RemoteSpecialist],
    name: &str,
    worker: Option<&str>,
) -> String {
    if here.is_empty() && elsewhere.is_empty() {
        return "This project has no private specialists to propose a handoff to. The user can \
                ask a shared bot directly, with an @mention."
            .into();
    }
    let place = worker.map_or_else(String::new, |worker| format!(" on {worker}"));
    format!(
        "No private specialist named {name}{place} in this project. Choose one of: {}. The user \
         can ask a shared bot directly, with an @mention.",
        choices(here, elsewhere)
    )
}

fn record(bots: &ProjectBotsRepository, request: &HandoffRequest) -> Result<Outcome, DbError> {
    let home = &request.home_chat_id;
    let Some(project) = bots.home_project(home)? else {
        return Ok(Err(
            "Only the coordinator in a project's Home can propose a handoff.".into(),
        ));
    };
    let mut here = bots.directory(&project)?.bots;
    if project != NO_PROJECT_ID {
        here.extend(bots.without_project()?);
    }
    let target = match pick(
        here,
        bots.remote_specialists(home)?,
        &request.specialist,
        request.worker.as_deref(),
    ) {
        Ok(target) => target,
        Err(message) => return Ok(Err(message)),
    };
    if bots.delegation(&project)? == BotDelegation::Manual {
        return Ok(Err(format!(
            "Delegation is set to Manual in this project, so it takes no proposals. Nothing was \
             sent. The user can ask {} directly.",
            target.name()
        )));
    }
    let waiting = bots.pending_handoffs(home)?;
    if waiting >= MAX_PENDING {
        return Ok(Err("Four proposals already wait for the user. Wait for \
            a decision before proposing another."
            .to_owned()));
    }
    let proposal = match &target {
        Target::Here(bot) => bots.propose_handoff(home, &bot.id, &request.question)?,
        Target::Elsewhere(bot) => bots.propose_remote_handoff(home, bot, &request.question)?,
    };
    let is_new = bots.pending_handoffs(home)? > waiting;
    let worker = proposal.elsewhere.map(|there| there.worker_name);
    let place = worker
        .as_ref()
        .map_or_else(String::new, |w| format!(" on {w}"));
    let coordinator = bots.placed_name(home)?.unwrap_or_default();
    let ask = is_new.then(|| format!("{coordinator} proposes asking {}{place}", proposal.name));
    let proposed = ProposedHandoff {
        id: proposal.id,
        specialist: proposal.name,
        worker,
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
