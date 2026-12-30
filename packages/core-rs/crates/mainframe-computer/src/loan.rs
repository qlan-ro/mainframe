//! A goal another model works on. Its child chat uses the approval of the chat
//! that gave the goal: it holds none, asks for none, and loses this one with
//! the approval's end or when the person takes over.

use std::sync::Arc;

use mainframe_types::computer::{ComputerMode, StopReason};
use mainframe_types::settings::ComputerModel;
use mainframe_types::sync::LockExt as _;

use crate::config::{SETTING_CATEGORY, SETTING_MODEL_KEY};
use crate::error::ComputerError;
use crate::service::ComputerUse;
use crate::session::{AppRequest, End, Grant, Session};

/// The provider whose model looks at the app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Provider {
    pub id: String,
    pub name: String,
}

impl Provider {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        let (id, name) = (id.into(), name.into());
        Self { id, name }
    }
}

/// Who looks or acts, and whose approval that takes.
#[derive(Debug, Clone, Copy)]
pub struct Actor<'a> {
    pub chat_id: &'a str,
    /// The chat that works on a goal of `chat_id`.
    pub child: Option<&'a str>,
}

impl<'a> From<&'a str> for Actor<'a> {
    fn from(chat_id: &'a str) -> Self {
        let child = None;
        Self { chat_id, child }
    }
}

pub(crate) struct Loan {
    child: String,
    mode: ComputerMode,
}

/// A goal that lost its approval. It can't touch the app any more.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GoalOver {
    pub child: String,
    /// Ended on purpose, so the chat that gave the goal waits for no result.
    pub cancelled: bool,
    pub why: &'static str,
}

pub(crate) type TellGoalOver = Box<dyn Fn(GoalOver) + Send + Sync>;

pub(crate) const TOOK_OVER: (bool, &str) = (false, "The person took over the app.");

/// Whether that end was on purpose, and what it was.
pub(crate) fn why(how: &End) -> (bool, &'static str) {
    match how {
        End::Stopped(StopReason::Person) => (true, "The person stopped Computer Use."),
        End::Released | End::Answered(_) | End::Stopped(StopReason::NotAnswered) => {
            (true, "The chat gave the app back.")
        }
        End::Stopped(StopReason::AppQuit) => (false, "The app quit."),
        End::Stopped(StopReason::AppReplaced) => (false, "The app was replaced."),
        End::Stopped(StopReason::ScreenLocked) => (false, "The screen was locked."),
        End::Stopped(StopReason::ProcessEnded) => (false, "The chat's own session ended."),
        End::Disconnected => (false, "The Computer Use helper disconnected."),
    }
}

impl ComputerUse {
    /// The model the person chose to drive apps. `None` is each chat's own.
    pub async fn model(&self) -> Option<ComputerModel> {
        let settings = &self.config().settings;
        let stored = settings.get(SETTING_CATEGORY, SETTING_MODEL_KEY).await;
        let stored = stored.unwrap_or_else(|error| {
            tracing::warn!(%error, "could not read the Computer Use model");
            None
        })?;
        serde_json::from_str(&stored)
            .inspect_err(|error| tracing::warn!(%error, "the stored Computer Use model is broken"))
            .ok()
    }

    /// Who hears of every goal that loses its approval. Set once.
    pub fn on_goal_over(&self, tell: impl Fn(GoalOver) + Send + Sync + 'static) {
        if self.goal_over.set(Box::new(tell)).is_err() {
            tracing::error!("two parts want to hear of Computer Use goals");
        }
    }

    /// Whether the chat's approval already allows what `request` asks for.
    #[must_use]
    pub fn covers(&self, request: &AppRequest) -> bool {
        self.session_of(&request.chat_id).is_some_and(|session| {
            let grant = session.grant();
            session.names_the_same(request) && grant.is_some_and(|grant| grant.mode >= request.mode)
        })
    }

    /// The provider the chat's approval names.
    #[must_use]
    pub fn provider_of(&self, chat_id: &str) -> Option<String> {
        self.session_of(chat_id).map(|s| s.provider.id.clone())
    }

    /// Lets `child` work on what `goal` asked for, in place of any earlier
    /// child. The chat may have been given another app since it asked.
    pub fn lend(&self, goal: &AppRequest, child: &str) -> Result<(), ComputerError> {
        // Locked throughout, so an end that comes meanwhile finds the loan.
        let state = self.state.lock_recover();
        let asked = |s: &&Arc<Session>| s.chat_id == goal.chat_id && s.names_the_same(goal);
        let session = state.session.as_ref().filter(asked);
        let session = session.ok_or(ComputerError::NoGrant)?;
        let grant = session.grant().ok_or(ComputerError::NoGrant)?;
        if grant.mode < goal.mode {
            return Err(ComputerError::SeeOnly);
        }
        let (child, mode) = (child.to_owned(), goal.mode);
        *session.loan.lock_recover() = Some(Loan { child, mode });
        Ok(())
    }

    pub(crate) fn call_in(&self, session: &Session, (cancelled, why): (bool, &'static str)) {
        let loan = session.loan.lock_recover().take();
        if let (Some(Loan { child, .. }), Some(tell)) = (loan, self.goal_over.get()) {
            tell(GoalOver {
                child,
                cancelled,
                why,
            });
        }
    }
}

impl Session {
    /// The grant as `child` may use it.
    pub(crate) fn lent_to(&self, child: Option<&str>) -> Option<Grant> {
        let mut grant = self.grant()?;
        if let Some(child) = child {
            let loan = self.loan.lock_recover();
            let loan = loan.as_ref().filter(|loan| loan.child == child)?;
            grant.mode = grant.mode.min(loan.mode);
        }
        Some(grant)
    }
}
