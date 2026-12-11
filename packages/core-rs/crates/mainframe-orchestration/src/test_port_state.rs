//! What [`FakePort`](crate::test_port::FakePort) holds and records.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::ChatMessage;

use crate::ports::{AdapterView, BoxFuture, ChatView, LaunchDefaults, LaunchRequest};
use crate::test_port_steer::FakeSteering;
use crate::test_support::model;

#[derive(Default)]
pub struct FakeState {
    pub chats: HashMap<String, ChatView>,
    pub messages: HashMap<String, Vec<ChatMessage>>,
    pub adapters: Vec<AdapterView>,
    pub defaults: HashMap<String, LaunchDefaults>,
    pub projects: HashSet<String>,
    pub sent: Vec<(String, String)>,
    pub steer_fails: bool,
    pub steer_attempts: usize,
    /// Every accepted steer, as `(chat, text)`.
    pub steered: Vec<(String, String)>,
    /// Receipts and transcripts for task-result steers.
    pub steering: FakeSteering,
    pub interrupted: Vec<String>,
    pub ignore_interrupt: bool,
    pub launched: Vec<LaunchRequest>,
    pub send_marks_working: bool,
    /// The effort a `send` makes its chat's session run at.
    pub send_runs_at: Option<EffortLevel>,
    /// `send` fails for these chats (their CLI does not start).
    pub send_fails: HashSet<String>,
    /// Every failed `send`.
    pub failed_sends: usize,
    /// Every retired chat, and whether its worktree went with it.
    pub retired: Vec<(String, bool)>,
    /// `chat` fails while set, as on a locked or broken database.
    pub chat_reads_fail: bool,
    /// Every `chat_changed` call, in order.
    pub changed: Vec<String>,
    /// `chat_changed` also emits `chat.updated`, as the daemon does.
    pub announce_changes: bool,
    /// Called synchronously right after `launch_chat` creates the chat, and
    /// before it returns. Lets a test land a state change (a Stop) exactly
    /// between "the child exists" and "the task is inserted" deterministically:
    /// `FakePort`'s other async methods complete without yielding, so there
    /// is no real race to win there otherwise.
    pub after_launch: Option<Arc<dyn Fn() + Send + Sync>>,
    /// Called at the start of every `interrupt`.
    pub before_interrupt: Option<Arc<dyn Fn() + Send + Sync>>,
    /// Awaited at the start of every `send`.
    pub before_send: Option<Arc<dyn Fn() -> BoxFuture<'static, ()> + Send + Sync>>,
}

impl FakeState {
    /// Project `p` and one available adapter, `claude`.
    pub fn with_claude() -> Self {
        Self {
            adapters: vec![AdapterView {
                id: "claude".into(),
                name: "Claude".into(),
                installed: true,
                available: true,
                unavailable_reason: None,
                models: vec![model("default", &[EffortLevel::Low, EffortLevel::High])],
                steer: true,
                auto_mode: true,
            }],
            projects: HashSet::from(["p".to_string()]),
            send_marks_working: true,
            ..Self::default()
        }
    }
}
