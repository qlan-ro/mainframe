//! [`ComputerUse`]: the one connection, the one chat that may hold an app, and
//! where every chat stands.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_types::computer::{ComputerPermission, ComputerState, computer_row_text};
use mainframe_types::sync::LockExt as _;
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use crate::config::ComputerConfig;
use crate::error::ComputerError;
use crate::link::{Link, NoReply};
use crate::protocol::{FromHelper, ToHelper};
use crate::session::{AppRequest, End, Phase, Session, answered};

const TITLE_CHARS: usize = 120;

#[derive(Default)]
pub(crate) struct State {
    pub link: Option<Arc<Link>>,
    pub missing: Vec<ComputerPermission>,
    pub session: Option<Arc<Session>>,
    /// Chats whose last session ended without them asking for it.
    pub ended: HashMap<String, End>,
}

pub struct ComputerUse {
    pub(crate) config: ComputerConfig,
    pub(crate) state: Mutex<State>,
    pub(crate) wake: Notify,
}

impl ComputerUse {
    #[must_use]
    pub fn new(config: ComputerConfig) -> Arc<Self> {
        Arc::new(Self {
            config,
            state: Mutex::default(),
            wake: Notify::new(),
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
        (self.config.on_change)(None);
    }

    /// Whether to offer the tools at all right now.
    pub async fn offered(&self) -> bool {
        self.link().await.is_ok()
    }

    pub async fn state_of(&self, chat_id: &str) -> ComputerState {
        if !self.enabled().await {
            return ComputerState::Off;
        }
        let state = self.state.lock_recover();
        if let Some(session) = state.session.as_ref().filter(|s| s.chat_id == chat_id) {
            return session
                .grant()
                .map_or(ComputerState::WaitingForApproval, |grant| {
                    ComputerState::Active {
                        app: grant.app,
                        mode: grant.mode,
                    }
                });
        }
        match state.ended.get(chat_id) {
            Some(End::Disconnected) => ComputerState::Disconnected,
            Some(_) => ComputerState::Stopped,
            None if state.link.is_none() => ComputerState::HelperMissing,
            None if !state.missing.is_empty() => ComputerState::PermissionMissing {
                missing: state.missing.clone(),
            },
            None => ComputerState::Ready,
        }
    }

    /// Asks the helper which permissions it has, then answers [`Self::state_of`].
    pub async fn check(&self, chat_id: &str) -> ComputerState {
        if let Ok(link) = self.link().await
            && let Ok(FromHelper::Status {
                missing_permissions,
                ..
            }) = link
                .ask(self.config.timing.status, |id| ToHelper::Status { id })
                .await
        {
            self.set_missing(missing_permissions);
        }
        self.state_of(chat_id).await
    }

    /// Asks the person, through the helper, for `request.app`, and waits up to
    /// `wait` for the answer. Asking the same again while the question is open
    /// waits on; asking for anything else gives back what the chat had.
    pub async fn request_app(
        self: &Arc<Self>,
        request: AppRequest,
        wait: Duration,
        cancel: &CancellationToken,
    ) -> Result<ComputerState, ComputerError> {
        let link = self.link().await?;
        let chat_id = request.chat_id.clone();
        let session = self.open(request, link)?;
        let mut phase = session.phase.subscribe();
        let decided = tokio::select! {
            biased;
            decided = phase.wait_for(|phase| !matches!(phase, Phase::Waiting)) => decided.is_ok(),
            () = session.finished() => false,
            () = cancel.cancelled() => {
                self.end(&session, End::Stopped);
                return Err(ComputerError::Cancelled);
            }
            () = tokio::time::sleep(wait) => return Ok(ComputerState::WaitingForApproval),
        };
        let phase = session.phase.borrow().clone();
        match phase {
            Phase::Denied => Err(ComputerError::Denied),
            Phase::Expired => Err(ComputerError::Expired),
            Phase::PermissionMissing(missing) => Ok(ComputerState::PermissionMissing { missing }),
            Phase::Granted(_) if decided => Ok(self.state_of(&chat_id).await),
            _ if self.is_connected() => Err(ComputerError::Cancelled),
            _ => Err(ComputerError::HelperMissing),
        }
    }

    /// The agent gives the app back.
    pub fn release(&self, chat_id: &str) {
        self.end_chat(chat_id, End::Released);
    }

    /// A Stop: ends the running call, the open question and the grant.
    pub fn stop(&self, chat_id: &str) {
        self.end_chat(chat_id, End::Stopped);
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
            Some(session)
                if session.is_waiting()
                    && (&session.app, session.mode) == (&request.app, request.mode) =>
            {
                return Ok(session);
            }
            Some(session) => self.end(&session, End::Released),
            None => {}
        }
        let session = Arc::new(Session::new(&request, link));
        {
            let mut state = self.state.lock_recover();
            if state.session.is_some() {
                return Err(ComputerError::OtherChat);
            }
            // The connection may have gone since it was read.
            if !state
                .link
                .as_ref()
                .is_some_and(|l| Arc::ptr_eq(l, &session.link))
            {
                return Err(ComputerError::HelperMissing);
            }
            state.ended.remove(&request.chat_id);
            state.session = Some(Arc::clone(&session));
        }
        (self.config.on_change)(Some(&session.chat_id));
        tokio::spawn(Arc::clone(self).follow(Arc::clone(&session), request));
        Ok(session)
    }

    /// Sees one session through: the question, then the grant until the chat's
    /// process ends.
    async fn follow(self: Arc<Self>, session: Arc<Session>, request: AppRequest) {
        let process = request.process.clone();
        let ask = session
            .link
            .ask(self.config.timing.approval, |id| ToHelper::RequestApp {
                id,
                chat_title: computer_row_text(&request.chat_title, TITLE_CHARS),
                chat_id: request.chat_id,
                app: request.app,
                mode: request.mode,
            });
        let answer = tokio::select! {
            biased;
            () = session.finished() => return,
            () = process.cancelled() => return self.end(&session, End::Stopped),
            answer = ask => answer,
        };
        if answer == Err(NoReply::Lost) {
            // The connection's own end finishes the session.
            return session.finished().await;
        }
        let phase = answered(answer, session.mode);
        if let Phase::PermissionMissing(missing) = &phase {
            self.set_missing(missing.clone());
        }
        let granted = matches!(phase, Phase::Granted(_));
        session.phase.send_replace(phase);
        if !granted {
            return self.end(&session, End::Released);
        }
        (self.config.on_change)(Some(&session.chat_id));
        tokio::select! {
            () = session.finished() => {}
            () = process.cancelled() => self.end(&session, End::Stopped),
        }
    }

    pub(crate) fn end(&self, session: &Arc<Session>, how: End) {
        {
            let mut state = self.state.lock_recover();
            if !state
                .session
                .as_ref()
                .is_some_and(|s| Arc::ptr_eq(s, session))
            {
                return;
            }
            state.session = None;
            if how != End::Released {
                state.ended.insert(session.chat_id.clone(), how);
            }
        }
        session.finish(how);
        if how != End::Disconnected {
            let chat_id = session.chat_id.clone();
            session.link.send(ToHelper::Cancel {
                chat_id: chat_id.clone(),
            });
            session.link.send(ToHelper::Release { chat_id });
        }
        (self.config.on_change)(Some(&session.chat_id));
    }
}
