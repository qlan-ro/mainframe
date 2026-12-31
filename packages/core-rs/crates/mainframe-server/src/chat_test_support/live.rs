//! What a live stub's sessions share with the test driving them.
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::ControlResponse;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use tokio::sync::Notify;

/// What a live stub's sessions share with the test driving them.
#[derive(Default)]
pub(crate) struct LiveStub {
    pub(super) sinks: Mutex<HashMap<String, Arc<dyn SessionSink>>>,
    pub(super) answers: Mutex<Vec<ControlResponse>>,
    /// Every message sent to a session, as `(chat, text)`.
    pub(super) sent: Mutex<Vec<(String, String)>>,
    /// The permission mode each session was started with, as `(chat, mode)`.
    pub(super) modes: Mutex<Vec<(String, Option<ExecutionMode>)>>,
    /// The mode the sessions report they run in.
    pub(crate) effective: Mutex<Option<PermissionMode>>,
    /// The sessions' provider turned their Auto down.
    pub(crate) auto_turned_down: AtomicBool,
    /// Every steer a session took, as `(chat, text, uuid)`.
    pub(super) steered: Mutex<Vec<(String, String, Option<String>)>>,
    /// Sessions acknowledge queued input by replaying its uuid, as Claude.
    pub(crate) replay_ack: AtomicBool,
    /// Sessions report work outliving their turn (a background command).
    pub(crate) work_busy: AtomicBool,
    /// Sessions refuse input, as a provider busy with maintenance does.
    pub(crate) not_ready: AtomicBool,
    /// A stopped session reports its exit from another task, as Claude's does.
    pub(crate) exit_on_kill: AtomicBool,
    /// That report races the return of the kill, which it otherwise precedes.
    pub(crate) late_exit: AtomicBool,
    /// Sessions never confirm they stopped.
    pub(crate) refuse_kill: AtomicBool,
    /// Sessions refuse the user's Stop, as a CLI that ignores the interrupt.
    pub(crate) refuse_interrupt: AtomicBool,
    /// Sessions take the user's Stop as Codex does (`stop.rs`).
    pub(crate) codex_stop: AtomicBool,
    /// Chats whose provider turn is running: from a send until `end_turn`.
    pub(super) running: Mutex<HashSet<String>>,
    /// Woken each time a Codex-like Stop starts waiting for its turn to end.
    pub(crate) stop_waits: Notify,
}

impl LiveStub {
    /// The sink of the session spawned for `chat_id`.
    pub(crate) fn sink(&self, chat_id: &str) -> Arc<dyn SessionSink> {
        self.sinks.lock().unwrap()[chat_id].clone()
    }

    /// Whether a session was spawned for `chat_id`.
    pub(crate) fn has_sink(&self, chat_id: &str) -> bool {
        self.sinks.lock().unwrap().contains_key(chat_id)
    }

    /// What the sessions were sent, oldest first, as `(chat, text)`.
    pub(crate) fn sent(&self) -> Vec<(String, String)> {
        self.sent.lock().unwrap().clone()
    }

    /// The permission modes the sessions were started with, oldest first.
    pub(crate) fn modes(&self) -> Vec<(String, Option<ExecutionMode>)> {
        self.modes.lock().unwrap().clone()
    }

    /// What the sessions took as steers, oldest first.
    pub(crate) fn steered(&self) -> Vec<(String, String, Option<String>)> {
        self.steered.lock().unwrap().clone()
    }

    /// Every permission answer the sessions received, oldest first.
    pub(crate) fn answers(&self) -> Vec<ControlResponse> {
        self.answers.lock().unwrap().clone()
    }
}
