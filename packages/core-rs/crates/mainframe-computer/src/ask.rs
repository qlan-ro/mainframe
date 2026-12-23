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
        let request = ToHelper::Observe {
            id: running.request_id(),
            chat_id: chat_id.to_owned(),
            grant_id: grant.grant_id,
        };
        let observation = match running.ask(cancel, self.timing().observe, request).await {
            Ok(FromHelper::Observed { observation, .. }) => observation,
            other => return Err(not_observed(&other)),
        };
        if !is_valid(&observation) {
            tracing::warn!(chat_id, "the computer helper broke the observation limits");
            return Err(ComputerError::NotObserved);
        }
        running.keep(Look::of(&observation))?;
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
        let request = ToHelper::Act {
            id: running.request_id(),
            chat_id: chat_id.to_owned(),
            grant_id: grant.grant_id,
            observation_id: observation_id.to_owned(),
            actions: actions.clone(),
        };
        let limit = self.timing().batch(actions.len());
        let outcomes = outcomes(running.ask(cancel, limit, request).await, actions.len());
        let row = rows::acted(&grant.app.name, &look, &actions, &outcomes);
        if outcomes.iter().all(|o| o.status == OutcomeStatus::Done)
            && let Err(ended) = running.keep(look)
        {
            tracing::debug!(chat_id, %ended, "the observation no longer serves");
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

fn not_observed(reply: &Result<FromHelper, NoReply>) -> ComputerError {
    match reply {
        Ok(FromHelper::Failed { reason, .. }) | Err(NoReply::Unseen(reason)) => match reason {
            Reason::PersonTookOver => ComputerError::PersonTookOver,
            Reason::NoGrant => ComputerError::NoGrant,
            Reason::AppHidden => ComputerError::AppHidden,
            Reason::Interrupted => ComputerError::Cancelled,
            _ => ComputerError::NotObserved,
        },
        Err(NoReply::NotSent) => ComputerError::Cancelled,
        Ok(_) => ComputerError::NotObserved,
    }
}

/// One outcome per action. Once sent, what the helper didn't report is unknown.
fn outcomes(reply: Result<FromHelper, NoReply>, count: usize) -> Vec<Outcome> {
    let outcome = |status, reason| Outcome { status, reason };
    let unknown = |reason| outcome(OutcomeStatus::Unknown, Some(reason));
    let cancelled = outcome(OutcomeStatus::Cancelled, None);
    let (mut outcomes, rest) = match reply {
        Ok(FromHelper::Acted { outcomes, .. }) => (outcomes, unknown(Reason::Other)),
        Ok(FromHelper::Failed { reason, .. }) => {
            let refused = outcome(OutcomeStatus::Refused, Some(reason));
            (vec![refused], cancelled)
        }
        Ok(_) => (Vec::new(), unknown(Reason::Other)),
        Err(NoReply::NotSent) => (Vec::new(), cancelled),
        Err(NoReply::Unseen(reason)) => (Vec::new(), unknown(reason)),
    };
    outcomes.resize(count, rest);
    outcomes
}
