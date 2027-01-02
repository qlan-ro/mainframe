//! The fake every idle-compaction and queue test starts from: spawned,
//! ready and quiet, on Claude's one-hour cache.

use super::*;

impl IdleTestSession {
    pub fn new() -> Self {
        Self {
            inner: crate::test_support::FakeSession {
                spawned: true,
                activity: Some(100),
                ..Default::default()
            },
            supported: true,
            class: CacheClassification::Claude1h,
            ready: AtomicBool::new(true),
            requests: Mutex::new(Vec::new()),
            sent: Mutex::new(Vec::new()),
            steered: Mutex::new(Vec::new()),
            skills: Mutex::new(Vec::new()),
            task_results_steered: Mutex::new(Vec::new()),
            sink: Mutex::new(None),
            started: tokio::sync::Notify::new(),
            finish: tokio::sync::Notify::new(),
            fail: false,
            hold_compact_boundary: false,
            can_steer: false,
            stop_outcome: InterruptOutcome::Stopped,
            legacy: false,
            send_failure: Mutex::new(None),
            steer_failure: Mutex::new(None),
            acknowledge_by_echo: false,
            reads_slash: false,
            replay_ack: false,
            capture_guard: false,
            write_guard: Default::default(),
            history: Default::default(),
            send_timeout: None,
            hold_send: AtomicBool::new(false),
            send_started: tokio::sync::Notify::new(),
            quiescence: Mutex::new(mainframe_adapter_api::adapter::InputQuiescence::Quiet),
            turn_quiescence: Mutex::new(mainframe_adapter_api::adapter::InputQuiescence::Quiet),
            beside_turn: AtomicBool::new(false),
            during_interrupt: Mutex::new(None),
            during_steer: Mutex::new(None),
            interrupt_failure: Mutex::new(None),
            context_report: Mutex::new(None),
            lock_probe: Default::default(),
        }
    }
}
