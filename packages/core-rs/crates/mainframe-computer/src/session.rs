//! One chat's open question or grant. There is at most one at a time.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use mainframe_types::computer::{
    ComputerApp, ComputerMode, ComputerQuestion, ComputerState, StopReason, computer_row_text,
};
use mainframe_types::sync::LockExt as _;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use crate::blocked::is_blocked;
use crate::error::ComputerError;
use crate::link::{Link, NoReply};
use crate::loan::{Loan, Provider};
use crate::protocol::{AppAnswer, AppTarget, FromHelper, Reason, ToHelper};
use crate::view::{Look, is_id};

const APP_NAME_CHARS: usize = 60;

/// What an agent asks for.
#[derive(Debug, Clone)]
pub struct AppRequest {
    pub chat_id: String,
    pub chat_title: String,
    /// Who gets the pictures: the panel names it, and nobody else may look.
    pub provider: Provider,
    /// Another one, which gets the account of a goal. The panel names it too.
    pub reports_to: Option<Provider>,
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

/// What a question that led to no grant comes to for the agent.
pub(crate) type Answer = Result<ComputerState, ComputerError>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum End {
    /// The agent gave the app back or asked for another one.
    Released,
    Answered(Answer),
    Stopped(StopReason),
    Disconnected,
}

pub(crate) struct Session {
    pub chat_id: String,
    pub app: AppTarget,
    pub mode: ComputerMode,
    pub provider: Provider,
    pub reports_to: Option<Provider>,
    pub link: Arc<Link>,
    /// The question's own request.
    pub request_id: u64,
    /// `None` while the question is open.
    pub granted: watch::Sender<Option<Grant>>,
    pub look: Mutex<Option<Look>>,
    /// A panel for this chat is open in the helper.
    pub waiting: AtomicBool,
    pub loan: Mutex<Option<Loan>>,
    running: Mutex<Option<Call>>,
    over: CancellationToken,
    how: OnceLock<End>,
}

#[derive(Clone)]
struct Call {
    request_id: u64,
    interrupted: CancellationToken,
}

/// The one call a chat may run at a time.
pub(crate) struct Running<'a> {
    session: &'a Session,
    call: Call,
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
            provider: request.provider.clone(),
            reports_to: request.reports_to.clone(),
            request_id: link.next_id(),
            link,
            granted: watch::Sender::new(None),
            look: Mutex::new(None),
            waiting: AtomicBool::new(false),
            loan: Mutex::new(None),
            running: Mutex::new(None),
            over: CancellationToken::new(),
            how: OnceLock::new(),
        }
    }

    pub(crate) fn asks_the_same(&self, request: &AppRequest) -> bool {
        self.mode == request.mode && self.names_the_same(request)
    }

    /// Whether the panel named the app and the receivers of `request`.
    pub(crate) fn names_the_same(&self, request: &AppRequest) -> bool {
        (&self.app, &self.provider, &self.reports_to)
            == (&request.app, &request.provider, &request.reports_to)
    }

    pub(crate) fn grant(&self) -> Option<Grant> {
        self.granted.borrow().clone()
    }

    pub(crate) fn has_grant(&self, grant_id: &str) -> bool {
        let grant = self.granted.borrow();
        grant.as_ref().is_some_and(|g| g.grant_id == grant_id)
    }

    /// What the open panel asks. The one for the app is gone before its grant.
    pub(crate) fn question(&self) -> Option<ComputerQuestion> {
        let waiting = self.waiting.load(Ordering::Relaxed);
        waiting.then(|| match self.grant() {
            Some(_) => ComputerQuestion::Press,
            None => ComputerQuestion::App,
        })
    }

    pub(crate) fn finish(&self, how: End) {
        self.how.get_or_init(|| how);
        self.over.cancel();
    }

    pub(crate) async fn finished(&self) {
        self.over.cancelled().await;
    }

    pub(crate) fn how(&self) -> Option<&End> {
        self.how.get()
    }

    /// Tells the helper to end whatever this session has there.
    pub(crate) fn take_leave(&self) {
        let running = self.running.lock_recover().as_ref().map(|c| c.request_id);
        let grant = self.grant();
        let request = if grant.is_some() {
            running
        } else {
            Some(self.request_id)
        };
        if let Some(request_id) = request {
            self.cancel(request_id);
        }
        if let Some(Grant { grant_id, .. }) = grant {
            let chat_id = self.chat_id.clone();
            self.link.send(ToHelper::Release { chat_id, grant_id });
        }
    }

    fn cancel(&self, request_id: u64) {
        let chat_id = self.chat_id.clone();
        self.link.send(ToHelper::Cancel {
            chat_id,
            request_id,
        });
    }

    pub(crate) fn begin(&self) -> Result<Running<'_>, ComputerError> {
        let mut running = self.running.lock_recover();
        if running.is_some() {
            return Err(ComputerError::Busy);
        }
        let call = Call {
            request_id: self.link.next_id(),
            interrupted: CancellationToken::new(),
        };
        *running = Some(call.clone());
        Ok(Running {
            session: self,
            call,
        })
    }

    /// The person took over: the running call ends, and the agent has to look
    /// again before it acts.
    pub(crate) fn interrupt(&self) {
        let mut look = self.look.lock_recover();
        if let Some(call) = &*self.running.lock_recover() {
            call.interrupted.cancel();
        }
        *look = None;
    }
}

impl Running<'_> {
    pub(crate) fn request_id(&self) -> u64 {
        self.call.request_id
    }

    /// Keeps `look` to act on, unless the person took over since it was taken.
    pub(crate) fn keep(&self, look: Look) -> Result<(), ComputerError> {
        let mut latest = self.session.look.lock_recover();
        if self.call.interrupted.is_cancelled() {
            return Err(ComputerError::PersonTookOver);
        }
        *latest = Some(look);
        Ok(())
    }

    /// Sends `message` and waits for its reply, unless the session, the call
    /// or the person ends it first. A reply that made it counts.
    pub(crate) async fn ask(
        &self,
        cancel: &CancellationToken,
        limit: std::time::Duration,
        message: ToHelper,
    ) -> Result<FromHelper, NoReply> {
        let Session { over, link, .. } = self.session;
        let interrupted = &self.call.interrupted;
        if over.is_cancelled() || interrupted.is_cancelled() || cancel.is_cancelled() {
            return Err(NoReply::NotSent);
        }
        let reply = tokio::select! {
            biased;
            reply = link.ask(self.call.request_id, limit, message) => reply,
            () = over.cancelled() => Err(NoReply::Unseen(self.session.ended_reason())),
            () = interrupted.cancelled() => Err(NoReply::Unseen(Reason::PersonTookOver)),
            () = cancel.cancelled() => Err(NoReply::Unseen(Reason::Interrupted)),
        };
        if matches!(reply, Err(NoReply::Unseen(_))) && !over.is_cancelled() {
            self.session.cancel(self.call.request_id);
        }
        reply
    }
}

impl Session {
    fn ended_reason(&self) -> Reason {
        match self.how() {
            Some(End::Disconnected) => Reason::Disconnected,
            Some(End::Stopped(StopReason::AppQuit | StopReason::AppReplaced)) => Reason::NoWindow,
            _ => Reason::Interrupted,
        }
    }
}

/// The grant in the helper's answer, never wider than what was asked, or what
/// the answer means without one. Only `denied` is the person's no.
pub(crate) fn answered(
    reply: Result<FromHelper, NoReply>,
    asked: ComputerMode,
) -> Result<Grant, Answer> {
    let answer = match reply {
        Ok(FromHelper::Answer { answer, .. }) => answer,
        Ok(_) => return Err(Err(ComputerError::NotAnswered)),
        Err(_) => return Err(Err(ComputerError::Expired)),
    };
    Err(Err(match answer {
        AppAnswer::Approved { app, .. } if is_blocked(&app.bundle_id) => ComputerError::Blocked,
        AppAnswer::Approved {
            grant_id,
            app,
            mode: Some(mode),
        } if is_id(&grant_id) => {
            return Ok(Grant {
                grant_id,
                app: ComputerApp {
                    name: computer_row_text(&app.name, APP_NAME_CHARS),
                    bundle_id: computer_row_text(&app.bundle_id, 255),
                },
                mode: mode.min(asked),
            });
        }
        AppAnswer::PermissionMissing {
            missing_permissions: missing,
        } => return Err(Ok(ComputerState::PermissionMissing { missing })),
        AppAnswer::Denied => ComputerError::Denied,
        AppAnswer::Expired => ComputerError::Expired,
        AppAnswer::NotFound => ComputerError::NotFound,
        AppAnswer::NotRunning => ComputerError::NotRunning,
        AppAnswer::Blocked => ComputerError::Blocked,
        AppAnswer::Busy => ComputerError::OtherChat,
        AppAnswer::CoolingDown => ComputerError::CoolingDown,
        AppAnswer::Approved { .. } | AppAnswer::Unknown => ComputerError::NotAnswered,
    }))
}
