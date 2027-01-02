//! The one request on screen, and the only way from there to a signature. It
//! holds what the window shows and signs exactly that.

use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::canonical::approval_bytes;
use super::daemon::Approval;
use super::failure::Failure;
use super::keys::{self, ApprovalKey, KeyStore};
use super::known::KnownWorkers;
use super::secret::Secret;
use super::view::{View, Worker};
use super::wire::{Request, Status, ValueSource};

/// A click or a key press meant for the window below must not approve.
const ON_SCREEN_FIRST: Duration = Duration::from_millis(1200);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    /// `shown` is when the window first had it.
    Waiting { shown: Option<Instant> },
    /// Decided. The window is on its way out and a next request has to wait.
    Closing,
    /// Nothing left to approve. The window says why until it is closed.
    Ended,
}

struct Open {
    worker: Worker,
    view: View,
    phase: Phase,
}

/// Which request ended, for the main window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subject {
    pub worker_id: String,
    pub request_id: String,
}

pub struct Desk {
    keys: Box<dyn KeyStore>,
    known: KnownWorkers,
    open: Mutex<Option<Open>>,
    turn: Mutex<()>,
}

impl Desk {
    pub fn new(keys: Box<dyn KeyStore>, known: KnownWorkers) -> Self {
        Self {
            keys,
            known,
            open: Mutex::new(None),
            turn: Mutex::new(()),
        }
    }

    fn slot(&self) -> MutexGuard<'_, Option<Open>> {
        self.open.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Gives a worker without a key this Mac's, and refuses one that another
    /// key controls or that is not the one this Mac knows. No key goes to a
    /// worker whose id is not remembered first.
    pub fn connect(&self, worker: &Worker) -> Result<Status, Failure> {
        let daemon = worker.daemon.as_ref();
        let status = daemon.status()?;
        self.confirm(worker, &status)?;
        if status.signing_key.is_some() {
            self.key_for(&status)?;
            return Ok(status);
        }
        let _turn = self.turn.lock().unwrap_or_else(|e| e.into_inner());
        let key = keys::existing_or_new(self.keys.as_ref())?;
        let status = match daemon.register_key(&key.public_key()) {
            // Someone else was faster; the comparison below decides.
            Err(Failure::Refused(code)) if code == "signing_key_registered" => daemon.status()?,
            answer => answer?,
        };
        self.confirm(worker, &status)?;
        self.key_for(&status)?;
        Ok(status)
    }

    fn confirm(&self, worker: &Worker, status: &Status) -> Result<(), Failure> {
        let address = worker.address();
        self.known
            .confirm(&worker.id, address.as_deref(), &status.worker_id)
    }

    /// This Mac's key, if it is the one the worker obeys.
    fn key_for(&self, status: &Status) -> Result<ApprovalKey, Failure> {
        let own = keys::existing(self.keys.as_ref())?;
        let registered = status.signing_key.as_ref().map(|key| &key.key_id);
        own.filter(|key| Some(&key.id()) == registered)
            .ok_or(Failure::OtherKey)
    }

    /// Fetches the request and puts it on screen. One that is already there
    /// stays until it expires: a request that took its place could be approved
    /// by mistake. `now_ms` is the time as requests give it.
    pub fn open(&self, worker: Worker, request_id: &str, now_ms: i64) -> Result<Shown, Failure> {
        if let Some(shown) = blocked(self.slot().as_ref(), &worker, request_id, now_ms)? {
            return Ok(shown);
        }
        let status = self.connect(&worker)?;
        let request = worker.daemon.request(request_id)?;
        if request.id != request_id || request.worker_id != status.worker_id {
            return Err(Failure::OtherWorker);
        }
        if !request.is_showable() {
            return Err(Failure::NotShowable);
        }
        let view = View::of(&worker, request)?;
        let mut slot = self.slot();
        if let Some(shown) = blocked(slot.as_ref(), &worker, request_id, now_ms)? {
            return Ok(shown);
        }
        *slot = Some(Open {
            worker,
            view,
            phase: Phase::Waiting { shown: None },
        });
        Ok(Shown::Now)
    }

    /// What the window shows. The first call starts the time it has to be on
    /// screen before it can be approved.
    pub fn show(&self, now: Instant) -> Result<View, Failure> {
        let mut slot = self.slot();
        let open = slot.as_mut().ok_or(Failure::NotOpen)?;
        let Phase::Waiting { shown } = &mut open.phase else {
            return Err(Failure::NotOpen);
        };
        shown.get_or_insert(now);
        Ok(open.view.clone())
    }

    fn current(&self, request_id: &str) -> Result<(Worker, Request, Option<Instant>), Failure> {
        match self.slot().as_ref() {
            Some(Open {
                worker,
                view,
                phase: Phase::Waiting { shown },
            }) if view.request.id == request_id => {
                Ok((worker.clone(), view.request.clone(), *shown))
            }
            _ => Err(Failure::NotOpen),
        }
    }

    /// Signs what is on screen and sends it. Whatever changed since then, on
    /// the worker or in its key, ends the request without a signature.
    pub fn approve(
        &self,
        request_id: &str,
        value: Option<Secret>,
        every_session: bool,
        now: Instant,
    ) -> Result<(), Failure> {
        let _turn = self.turn.try_lock().map_err(|_| Failure::TooSoon)?;
        let (worker, request, shown) = self.current(request_id)?;
        if shown.is_none_or(|shown| now.duration_since(shown) < ON_SCREEN_FIRST) {
            return Err(Failure::TooSoon);
        }
        let value = match request.value {
            ValueSource::WithApproval => Some(
                value
                    .filter(|v| !v.is_empty())
                    .ok_or(Failure::ValueMissing)?,
            ),
            ValueSource::None | ValueSource::Held => None,
        };
        let key = self
            .key_for_unchanged(&worker, &request)
            .map_err(|failure| self.end(request_id, failure))?;
        if every_session
            && !request
                .grant
                .as_ref()
                .is_some_and(|g| g.send.is_some() && g.duration == super::wire::Duration::Once)
        {
            return Err(Failure::Changed);
        }
        let bytes = approval_bytes(&request, value.as_ref(), every_session);
        let approval = Approval {
            every_session,
            key_id: key.id(),
            signature: key.sign(&bytes),
            value: value.as_ref(),
        };
        if let Err(failure) = worker.daemon.approve(request_id, approval) {
            return Err(self.end(request_id, failure));
        }
        self.enter(request_id, Phase::Closing);
        Ok(())
    }

    /// The key to sign with, if the worker, its key and the request are still
    /// the ones on screen.
    fn key_for_unchanged(
        &self,
        worker: &Worker,
        request: &Request,
    ) -> Result<ApprovalKey, Failure> {
        let status = worker.daemon.status()?;
        if status.worker_id != request.worker_id {
            return Err(Failure::OtherWorker);
        }
        let key = self.key_for(&status)?;
        if worker.daemon.request(&request.id)? != *request {
            return Err(Failure::Changed);
        }
        Ok(key)
    }

    pub fn decline(&self, request_id: &str) -> Result<(), Failure> {
        let _turn = self.turn.try_lock().map_err(|_| Failure::TooSoon)?;
        let (worker, _, _) = self.current(request_id)?;
        if let Err(failure) = worker.daemon.decline(request_id) {
            return Err(self.end(request_id, failure));
        }
        self.enter(request_id, Phase::Closing);
        Ok(())
    }

    /// The request on screen, whatever became of it.
    pub fn subject(&self) -> Option<Subject> {
        self.slot().as_ref().map(Open::subject)
    }

    /// The window is gone. Answers the request if nobody decided it: that one
    /// keeps waiting on its worker.
    pub fn close(&self) -> Option<Subject> {
        let open = self.slot().take()?;
        matches!(open.phase, Phase::Waiting { .. }).then(|| open.subject())
    }

    /// Ends the request when `failure` leaves nothing to approve.
    fn end(&self, request_id: &str, failure: Failure) -> Failure {
        if failure.is_final() {
            self.enter(request_id, Phase::Ended);
        }
        failure
    }

    fn enter(&self, request_id: &str, phase: Phase) {
        let mut slot = self.slot();
        if let Some(open) = slot.as_mut().filter(|o| o.view.request.id == request_id) {
            open.phase = phase;
        }
    }
}

/// Whether the window has to be drawn for a request or has it already.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shown {
    Now,
    Already,
}

impl Open {
    fn subject(&self) -> Subject {
        Subject {
            worker_id: self.worker.id.clone(),
            request_id: self.view.request.id.clone(),
        }
    }
}

fn blocked(
    open: Option<&Open>,
    worker: &Worker,
    id: &str,
    now_ms: i64,
) -> Result<Option<Shown>, Failure> {
    let Some(open) = open else { return Ok(None) };
    let same = open.worker.id == worker.id && open.view.request.id == id;
    match open.phase {
        Phase::Ended => Ok(None),
        Phase::Waiting { .. } if now_ms >= open.view.request.expires_at => Ok(None),
        Phase::Waiting { .. } if same => Ok(Some(Shown::Already)),
        Phase::Waiting { .. } | Phase::Closing => Err(Failure::AlreadyOpen),
    }
}
