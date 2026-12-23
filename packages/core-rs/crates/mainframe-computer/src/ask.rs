//! Looking at the approved app and acting in it.

use std::sync::Arc;

use mainframe_types::computer::ComputerMode;
use mainframe_types::sync::LockExt as _;
use tokio_util::sync::CancellationToken;

use crate::error::ComputerError;
use crate::link::NoReply;
use crate::protocol::{Action, FromHelper, Outcome, OutcomeStatus, Reason, ToHelper};
use crate::rows;
use crate::service::ComputerUse;
use crate::session::{Grant, Session};
use crate::view::{Acted, Look, Seen, is_valid};

impl ComputerUse {
    /// The approved app's window as it is now.
    pub async fn observe(
        &self,
        chat_id: &str,
        cancel: &CancellationToken,
    ) -> Result<Seen, ComputerError> {
        let (session, grant) = self.granted(chat_id).await?;
        let running = session.begin()?;
        *session.look.lock_recover() = None;
        let ask = session
            .link
            .ask(self.timing().observe, |id| ToHelper::Observe {
                id,
                chat_id: chat_id.to_owned(),
                grant_id: grant.grant_id.clone(),
            });
        let observation = match running.guard(cancel, ask).await {
            Ok(FromHelper::Observed { observation, .. }) => observation,
            Ok(_) => return Err(ComputerError::NotObserved),
            Err(end) => {
                cancel_in_helper(&session);
                return Err(match end {
                    NoReply::Cancelled => ComputerError::Cancelled,
                    NoReply::Lost | NoReply::TimedOut => ComputerError::NotObserved,
                });
            }
        };
        if !is_valid(&observation) {
            tracing::warn!(chat_id, "the computer helper broke the observation limits");
            return Err(ComputerError::NotObserved);
        }
        *session.look.lock_recover() = Some(Look::of(&observation));
        Ok(Seen {
            row: rows::looked(&grant.app.name),
            app: grant.app,
            observation,
        })
    }

    /// Sends `actions` once. Whatever happens after that, no action is sent
    /// again: one whose end nobody saw is reported as unknown.
    pub async fn act(
        &self,
        chat_id: &str,
        observation_id: &str,
        actions: Vec<Action>,
        cancel: &CancellationToken,
    ) -> Result<Acted, ComputerError> {
        let (session, grant) = self.granted(chat_id).await?;
        if grant.mode != ComputerMode::SeeAndControl {
            return Err(ComputerError::SeeOnly);
        }
        let running = session.begin()?;
        let look = take_look(&session, observation_id, &actions)?;
        let limit = self.timing().batch(actions.len());
        let ask = session.link.ask(limit, |id| ToHelper::Act {
            id,
            chat_id: chat_id.to_owned(),
            grant_id: grant.grant_id.clone(),
            observation_id: observation_id.to_owned(),
            actions: actions.clone(),
        });
        let reply = running.guard(cancel, ask).await;
        if reply.is_err() {
            cancel_in_helper(&session);
        }
        let outcomes = outcomes(reply, actions.len());
        let row = rows::acted(&grant.app.name, &look, &actions, &outcomes);
        if outcomes.iter().all(|o| o.status == OutcomeStatus::Done) {
            *session.look.lock_recover() = Some(look);
        }
        Ok(Acted { row, outcomes })
    }

    async fn granted(&self, chat_id: &str) -> Result<(Arc<Session>, Grant), ComputerError> {
        self.link().await?;
        let session = self.session_of(chat_id).ok_or(ComputerError::NoGrant)?;
        let grant = session.grant().ok_or(ComputerError::NoGrant)?;
        Ok((session, grant))
    }
}

/// Takes the latest observation, so a batch that didn't end well leaves none
/// to act on.
fn take_look(
    session: &Session,
    observation_id: &str,
    actions: &[Action],
) -> Result<Look, ComputerError> {
    let mut latest = session.look.lock_recover();
    let look = latest
        .as_ref()
        .filter(|look| look.id == observation_id)
        .ok_or(ComputerError::StaleObservation)?;
    look.check(actions)?;
    latest.take().ok_or(ComputerError::StaleObservation)
}

fn cancel_in_helper(session: &Session) {
    session.link.send(ToHelper::Cancel {
        chat_id: session.chat_id.clone(),
    });
}

/// One outcome per action. What the helper didn't report is unknown.
fn outcomes(reply: Result<FromHelper, NoReply>, count: usize) -> Vec<Outcome> {
    let unknown = |reason| Outcome {
        status: OutcomeStatus::Unknown,
        reason: Some(reason),
    };
    let (mut outcomes, rest) = match reply {
        Ok(FromHelper::Acted { outcomes, .. }) => (outcomes, unknown(Reason::Other)),
        Ok(_) => (Vec::new(), unknown(Reason::Other)),
        Err(NoReply::Lost) => (Vec::new(), unknown(Reason::Disconnected)),
        Err(NoReply::TimedOut) => (Vec::new(), unknown(Reason::TimedOut)),
        Err(NoReply::Cancelled) => {
            let cancelled = Outcome {
                status: OutcomeStatus::Cancelled,
                reason: None,
            };
            (Vec::new(), cancelled)
        }
    };
    outcomes.resize(count, rest);
    outcomes
}
