//! One chat's open question or grant. There is at most one at a time.

use std::sync::{Arc, Mutex, OnceLock};

use mainframe_types::computer::{ComputerApp, ComputerMode, ComputerPermission, computer_row_text};
use mainframe_types::sync::LockExt as _;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use crate::error::ComputerError;
use crate::link::{Link, NoReply};
use crate::protocol::{AppAnswer, AppTarget, FromHelper};
use crate::view::{Look, is_id};

const APP_NAME_CHARS: usize = 60;

/// What an agent asks for.
#[derive(Debug, Clone)]
pub struct AppRequest {
    pub chat_id: String,
    pub chat_title: String,
    pub app: AppTarget,
    pub mode: ComputerMode,
    /// Fires when the chat's process ends or is stopped. The grant ends with it.
    pub process: CancellationToken,
}

#[derive(Debug, Clone)]
pub(crate) struct Grant {
    pub grant_id: String,
    pub app: ComputerApp,
    pub mode: ComputerMode,
}

/// How far the question got.
#[derive(Debug, Clone)]
pub(crate) enum Phase {
    Waiting,
    Granted(Grant),
    Denied,
    Expired,
    PermissionMissing(Vec<ComputerPermission>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum End {
    /// The agent gave the app back, or the question was answered with no.
    Released,
    Stopped,
    /// The app quit or was replaced: what a running action did is unknown.
    TargetGone,
    Disconnected,
}

pub(crate) struct Session {
    pub chat_id: String,
    pub app: AppTarget,
    pub mode: ComputerMode,
    pub link: Arc<Link>,
    pub phase: watch::Sender<Phase>,
    pub look: Mutex<Option<Look>>,
    running: Mutex<Option<CancellationToken>>,
    over: CancellationToken,
    how: OnceLock<End>,
}

/// The one call a chat may run at a time.
pub(crate) struct Running<'a> {
    session: &'a Session,
    interrupted: CancellationToken,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        *self.session.running.lock_recover() = None;
    }
}

impl Session {
    pub(crate) fn new(request: &AppRequest, link: Arc<Link>) -> Self {
        Self {
            chat_id: request.chat_id.clone(),
            app: request.app.clone(),
            mode: request.mode,
            link,
            phase: watch::Sender::new(Phase::Waiting),
            look: Mutex::new(None),
            running: Mutex::new(None),
            over: CancellationToken::new(),
            how: OnceLock::new(),
        }
    }

    pub(crate) fn is_waiting(&self) -> bool {
        matches!(*self.phase.borrow(), Phase::Waiting)
    }

    pub(crate) fn grant(&self) -> Option<Grant> {
        match &*self.phase.borrow() {
            Phase::Granted(grant) => Some(grant.clone()),
            _ => None,
        }
    }

    pub(crate) fn finish(&self, how: End) {
        self.how.get_or_init(|| how);
        self.over.cancel();
    }

    pub(crate) async fn finished(&self) {
        self.over.cancelled().await;
    }

    pub(crate) fn begin(&self) -> Result<Running<'_>, ComputerError> {
        let mut running = self.running.lock_recover();
        if running.is_some() {
            return Err(ComputerError::Busy);
        }
        let interrupted = CancellationToken::new();
        *running = Some(interrupted.clone());
        Ok(Running {
            session: self,
            interrupted,
        })
    }

    /// The person took over: the running call ends, and the agent has to look
    /// again before it acts.
    pub(crate) fn interrupt(&self) {
        *self.look.lock_recover() = None;
        if let Some(running) = &*self.running.lock_recover() {
            running.cancel();
        }
    }

    /// How a call ends that was still running when the session did.
    fn ended_reply(&self) -> NoReply {
        match self.how.get() {
            Some(End::TargetGone | End::Disconnected) => NoReply::Lost,
            _ => NoReply::Cancelled,
        }
    }
}

impl Running<'_> {
    /// `ask`, unless the session, the call or the person ends it first.
    pub(crate) async fn guard<T>(
        &self,
        cancel: &CancellationToken,
        ask: impl Future<Output = Result<T, NoReply>>,
    ) -> Result<T, NoReply> {
        tokio::select! {
            biased;
            () = self.session.over.cancelled() => Err(self.session.ended_reply()),
            () = self.interrupted.cancelled() => Err(NoReply::Cancelled),
            () = cancel.cancelled() => Err(NoReply::Cancelled),
            reply = ask => reply,
        }
    }
}

/// What the helper's answer means. A grant is never wider than what was asked.
pub(crate) fn answered(reply: Result<FromHelper, NoReply>, asked: ComputerMode) -> Phase {
    let answer = match reply {
        Ok(FromHelper::Answer { answer, .. }) => answer,
        Ok(_) => return Phase::Denied,
        Err(_) => return Phase::Expired,
    };
    match answer {
        AppAnswer::Granted {
            grant_id,
            app,
            mode,
        } if is_id(&grant_id) => Phase::Granted(Grant {
            grant_id,
            app: ComputerApp {
                name: computer_row_text(&app.name, APP_NAME_CHARS),
                bundle_id: computer_row_text(&app.bundle_id, 255),
            },
            mode: mode.min(asked),
        }),
        AppAnswer::Granted { .. } | AppAnswer::Denied => Phase::Denied,
        AppAnswer::Expired => Phase::Expired,
        AppAnswer::PermissionMissing {
            missing_permissions,
        } => Phase::PermissionMissing(missing_permissions),
    }
}
