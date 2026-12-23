//! [`ComputerUse`]: the one connection and the one chat that may hold an app.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use mainframe_types::computer::{ComputerHost, ComputerState, StopReason, computer_row_text};
use mainframe_types::sync::LockExt as _;
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use crate::blocked::is_blocked;
use crate::config::{Change, ComputerConfig};
use crate::error::ComputerError;
use crate::link::{Link, NoReply};
use crate::loan::{self, TellGoalOver};
use crate::protocol::{AppTarget, FromHelper, Reason, ToHelper};
use crate::session::{AppRequest, End, Session, answered};
use crate::state::State;

const TITLE_CHARS: usize = 120;

pub struct ComputerUse {
    pub(crate) config: ComputerConfig,
    pub(crate) state: Mutex<State>,
    pub(crate) wake: Notify,
    pub(crate) goal_over: OnceLock<TellGoalOver>,
}

impl ComputerUse {
    #[must_use]
    pub fn new(config: ComputerConfig) -> Arc<Self> {
        Arc::new(Self {
            config,
            state: Mutex::default(),
            wake: Notify::new(),
            goal_over: OnceLock::new(),
        })
    }

    /// Looks for the helper while Computer Use is switched on.
    pub fn start(self: &Arc<Self>) -> Option<tokio::task::JoinHandle<()>> {
        let supported = self.config.supported;
        supported.then(|| tokio::spawn(crate::connect::run(Arc::clone(self))))
    }

    /// The setting changed. Switched off, every grant is gone when this
    /// returns, however fast it is switched on again.
    pub async fn refresh(&self) {
        let link = self.state.lock_recover().link.clone();
        if let Some(link) = link
            && !self.enabled().await
        {
            self.disconnected(&link);
        }
        self.wake.notify_one();
        (self.config.on_change)(Change::All);
    }

    /// Whether chats get the tools: also while the helper is away, because the
    /// CLIs read the list only when they start.
    pub async fn offered(&self) -> bool {
        self.enabled().await
    }

    pub async fn state_of(&self, chat_id: &str) -> ComputerState {
        if !self.enabled().await {
            return ComputerState::Off;
        }
        self.state.lock_recover().of(chat_id)
    }

    pub async fn host(&self) -> ComputerHost {
        let state = if self.enabled().await {
            self.state.lock_recover().helper()
        } else {
            ComputerState::Off
        };
        ComputerHost {
            supported: self.config.supported,
            state,
        }
    }

    /// Asks the helper which permissions it has, then answers [`Self::state_of`].
    pub async fn check(&self, chat_id: &str) -> ComputerState {
        if let Ok(link) = self.link().await {
            let id = link.next_id();
            let limit = self.config.timing.status;
            let status = link.ask(id, limit, ToHelper::Status { id }).await;
            if let Ok(FromHelper::Status {
                missing_permissions,
                ..
            }) = status
            {
                self.set_missing(missing_permissions);
            }
        }
        self.state_of(chat_id).await
    }

    /// Asks the person, through the helper, for `request.app`, and waits up to
    /// `wait` for the answer. Asking the same again joins the open question or
    /// gives back its grant; asking for anything else first ends what the chat
    /// had. An answer nobody was waiting for is given to the next call.
    pub async fn request_app(
        self: &Arc<Self>,
        request: AppRequest,
        wait: Duration,
        cancel: &CancellationToken,
    ) -> Result<ComputerState, ComputerError> {
        let link = self.link().await?;
        let chat_id = request.chat_id.clone();
        if let Some(answer) = self.state.lock_recover().take_answer(&chat_id)? {
            return answer;
        }
        if matches!(&request.app, AppTarget::BundleId(id) if is_blocked(id)) {
            return Err(ComputerError::Blocked);
        }
        let session = self.open(request, link)?;
        let mut granted = session.granted.subscribe();
        tokio::select! {
            biased;
            () = session.finished() => {}
            _ = granted.wait_for(Option::is_some) => {}
            () = cancel.cancelled() => {
                self.end(&session, End::Released);
                return Err(ComputerError::Cancelled);
            }
            () = tokio::time::sleep(wait) => return Ok(ComputerState::WaitingForApproval),
        };
        match session.how() {
            None => Ok(self.state_of(&chat_id).await),
            Some(End::Answered(answer)) => {
                self.state.lock_recover().take_answer(&chat_id)?;
                answer.clone()
            }
            Some(End::Disconnected) => Err(ComputerError::HelperMissing),
            Some(End::Stopped(StopReason::Person)) => Err(ComputerError::StoppedByPerson),
            Some(_) => Err(ComputerError::Cancelled),
        }
    }

    /// The agent gives the app back.
    pub fn release(&self, chat_id: &str) {
        self.end_chat(chat_id, End::Released);
    }

    /// The person's Stop: ends the running call, the open question and the
    /// grant, and refuses new requests until [`Self::person_spoke`].
    pub fn stop(&self, chat_id: &str) {
        // First, so no request slips in between.
        self.state.lock_recover().stopped_by_person(chat_id);
        self.end_chat(chat_id, End::Stopped(StopReason::Person));
    }

    /// A turn was cancelled without our Stop, or long after it.
    pub fn interrupted(&self, chat_id: &str) {
        self.end_chat(chat_id, End::Stopped(StopReason::Person));
    }

    /// The person wrote to the chat, so it may ask again, and how its last
    /// approval ended is old news.
    pub fn person_spoke(&self, chat_id: &str) {
        let shown = self.state.lock_recover().person_spoke(chat_id);
        if shown {
            (self.config.on_change)(Change::Chat(chat_id.to_owned()));
        }
    }

    /// The chat is gone.
    pub fn forget(&self, chat_id: &str) {
        self.end_chat(chat_id, End::Released);
        self.state.lock_recover().chats.remove(chat_id);
    }

    fn end_chat(&self, chat_id: &str, how: End) {
        if let Some(session) = self.session_of(chat_id) {
            self.end(&session, how);
        }
    }

    fn open(
        self: &Arc<Self>,
        request: AppRequest,
        link: Arc<Link>,
    ) -> Result<Arc<Session>, ComputerError> {
        let current = self.state.lock_recover().session.clone();
        match current {
            Some(session) if session.chat_id != request.chat_id => {
                return Err(ComputerError::OtherChat);
            }
            Some(session) if session.asks_the_same(&request) => return Ok(session),
            Some(session) => self.end(&session, End::Released),
            None => {}
        }
        let session = Arc::new(Session::new(&request, link));
        self.state.lock_recover().begin(&session)?;
        (self.config.on_change)(Change::Chat(session.chat_id.clone()));
        tokio::spawn(Arc::clone(self).follow(Arc::clone(&session), request));
        Ok(session)
    }

    /// Sees one session through: the question, then the grant until the chat's
    /// process ends.
    async fn follow(self: Arc<Self>, session: Arc<Session>, request: AppRequest) {
        let process = request.process.clone();
        let question = ToHelper::RequestApp {
            id: session.request_id,
            chat_title: computer_row_text(&request.chat_title, TITLE_CHARS),
            chat_id: request.chat_id,
            provider: request.provider.name,
            reports_to: request.reports_to.map(|provider| provider.name),
            app: request.app,
            mode: request.mode,
        };
        let limit = self.config.timing.approval;
        let answer = tokio::select! {
            biased;
            () = session.finished() => return,
            () = process.cancelled() => {
                return self.end(&session, End::Stopped(StopReason::ProcessEnded));
            }
            answer = session.link.ask(session.request_id, limit, question) => answer,
        };
        if answer == Err(NoReply::Unseen(Reason::Disconnected)) {
            // The connection's own end finishes the session.
            return session.finished().await;
        }
        match answered(answer, session.mode) {
            Ok(grant) => session.granted.send_replace(Some(grant)),
            Err(answer) => {
                if let Ok(ComputerState::PermissionMissing { missing }) = &answer {
                    self.set_missing(missing.clone());
                }
                return self.end(&session, End::Answered(answer));
            }
        };
        (self.config.on_change)(Change::Chat(session.chat_id.clone()));
        tokio::select! {
            () = session.finished() => {}
            () = process.cancelled() => {
                self.end(&session, End::Stopped(StopReason::ProcessEnded));
            }
        }
    }

    pub(crate) fn end(&self, session: &Arc<Session>, how: End) {
        {
            let mut state = self.state.lock_recover();
            if !state.holds(session) {
                return;
            }
            // Before the slot is free, so no later request gets ahead of it.
            if how != End::Disconnected {
                session.take_leave();
            }
            state.session = None;
            state.note(&session.chat_id, how.clone());
        }
        let why = loan::why(&how);
        session.finish(how);
        self.call_in(session, why);
        (self.config.on_change)(Change::Chat(session.chat_id.clone()));
        if session.waiting.load(Ordering::Relaxed) {
            (self.config.on_change)(Change::Waiting(session.chat_id.clone()));
        }
    }
}
