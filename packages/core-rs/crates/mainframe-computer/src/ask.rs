//! Looking at the approved app and acting in it.

use std::sync::Arc;

use mainframe_types::computer::ComputerMode;
use mainframe_types::sync::LockExt as _;
use tokio_util::sync::CancellationToken;

use crate::error::ComputerError;
use crate::link::NoReply;
use crate::loan::Actor;
use crate::protocol::{Action, FromHelper, Observation, Outcome, OutcomeStatus, Reason, ToHelper};
use crate::rows;
use crate::service::ComputerUse;
use crate::session::{Grant, Session};
use crate::view::{Acted, Look, Seen, broken_limit};

impl ComputerUse {
    /// The approved app's window as it is now. Unless `wants_image`, an image
    /// comes only when the elements don't show enough.
    pub async fn observe(
        &self,
        actor: impl Into<Actor<'_>>,
        wants_image: bool,
        offset: usize,
        cancel: &CancellationToken,
    ) -> Result<Seen, ComputerError> {
        let actor = actor.into();
        let chat_id = actor.chat_id;
        let (session, grant) = self.granted(actor).await?;
        let running = session.begin()?;
        *session.look.lock_recover() = None;
        let request = ToHelper::Observe {
            offset,
            id: running.request_id(),
            chat_id: chat_id.to_owned(),
            grant_id: grant.grant_id,
            image: wants_image,
        };
        let observation = match running.ask(cancel, self.timing().observe, request).await {
            Ok(FromHelper::Observed { observation, .. }) => observation,
            other => return Err(not_observed(&other)),
        };
        let since = observation.since.is_some().then_some("since");
        if let Some(limit) = broken_limit(&observation).or(since) {
            tracing::warn!(
                chat_id,
                limit,
                "the computer helper broke the observation limits"
            );
            return Err(ComputerError::NotObserved);
        }
        running.keep(Look::of(&observation, offset))?;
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
        actor: impl Into<Actor<'_>>,
        observation_id: &str,
        actions: Vec<Action>,
        wants_image: bool,
        cancel: &CancellationToken,
    ) -> Result<Acted, ComputerError> {
        let actor = actor.into();
        let chat_id = actor.chat_id;
        let (session, grant) = self.granted(actor).await?;
        if grant.mode != ComputerMode::SeeAndControl {
            return Err(ComputerError::SeeOnly);
        }
        let running = session.begin()?;
        let (look, known) = take_look(&session, observation_id, &actions)?;
        let request = ToHelper::Act {
            id: running.request_id(),
            chat_id: chat_id.to_owned(),
            grant_id: grant.grant_id,
            observation_id: observation_id.to_owned(),
            actions: actions[..known].to_vec(),
            image: wants_image,
        };
        let limit = self.timing().batch(known);
        let mut reply = running.ask(cancel, limit, request).await;
        let view = view(&mut reply);
        let mut outcomes = outcomes(reply, known);
        leave_out(&mut outcomes, actions.len());
        let row = rows::acted(&grant.app.name, &look, &actions, &outcomes);
        let offset = look.offset;
        let view = view.and_then(|view| {
            let Some(look) = look.followed_by(&view) else {
                tracing::warn!(chat_id, "the computer helper sent changes to another look");
                return Err(Reason::Other);
            };
            if let Err(ended) = running.keep(look) {
                tracing::debug!(chat_id, %ended, "the view no longer serves");
                return Err(Reason::PersonTookOver);
            }
            Ok(view)
        });
        Ok(Acted {
            row,
            outcomes,
            offset,
            view,
        })
    }

    async fn granted(&self, actor: Actor<'_>) -> Result<(Arc<Session>, Grant), ComputerError> {
        self.link().await?;
        let session = self.session_of(actor.chat_id);
        let session = session.ok_or(ComputerError::NoGrant)?;
        let grant = session.lent_to(actor.child).ok_or(ComputerError::NoGrant)?;
        Ok((session, grant))
    }
}

/// Takes the latest observation: the next actions need the view that comes back.
fn take_look(
    session: &Session,
    observation_id: &str,
    actions: &[Action],
) -> Result<(Look, usize), ComputerError> {
    let mut latest = session.look.lock_recover();
    let look = latest
        .as_ref()
        .filter(|look| look.id == observation_id)
        .ok_or(ComputerError::StaleObservation)?;
    let known = look.check(actions)?;
    let look = latest.take().ok_or(ComputerError::StaleObservation)?;
    Ok((look, known))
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

/// Adds the outcomes of the actions that weren't sent.
fn leave_out(outcomes: &mut Vec<Outcome>, count: usize) {
    if outcomes.len() < count && outcomes.iter().all(|o| o.status == OutcomeStatus::Done) {
        outcomes.push(Outcome {
            status: OutcomeStatus::Refused,
            reason: Some(Reason::ElementGone),
        });
    }
    let cancelled = Outcome {
        status: OutcomeStatus::Cancelled,
        reason: None,
    };
    outcomes.resize(count, cancelled);
}

/// The window as it is after the actions, out of the helper's reply.
fn view(reply: &mut Result<FromHelper, NoReply>) -> Result<Observation, Reason> {
    match reply {
        Ok(FromHelper::Acted {
            observation,
            no_view,
            ..
        }) => match observation.take() {
            Some(view) => match broken_limit(&view) {
                None => Ok(view),
                Some(limit) => {
                    tracing::warn!(limit, "the computer helper broke the observation limits");
                    Err(Reason::Other)
                }
            },
            None => Err(no_view.unwrap_or(Reason::Other)),
        },
        Ok(FromHelper::Failed { reason, .. }) | Err(NoReply::Unseen(reason)) => Err(*reason),
        Err(NoReply::NotSent) => Err(Reason::Interrupted),
        Ok(_) => Err(Reason::Other),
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
