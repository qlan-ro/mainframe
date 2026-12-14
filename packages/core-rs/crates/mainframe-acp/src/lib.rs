//! The ACP v2 chat-facade server: JSON-RPC framing, the
//! `initialize` handshake, session setup rules, and the `_mainframe.dev`
//! extension namespace,
//! built over the vendored types in `mainframe_types::acp`. Pure logic only —
//! `mainframe-server` owns the axum socket shell (`/acp/{profile}`) this
//! crate is dispatched from, so it stays free of axum/tokio dependencies and
//! unit-testable without a socket.
#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::too_many_lines,
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

pub mod binary_frame;
mod capabilities;
pub mod children;
mod client_options;
mod connection;
mod container_index;
pub mod encoder;
mod gate_choices;
mod gate_forms;
mod gate_questions;
mod gate_registry;
mod gate_rich;
pub mod gates;
pub mod history_around;
pub mod history_page;
pub mod history_search;
pub mod history_window;
mod initialize;
mod item_window;
pub mod plans;
pub mod prompt;
mod replay_batch;
mod replay_previews;
pub mod resume;
pub mod revision_log;
pub mod rpc;
pub mod session_config;
pub mod session_setup;
pub mod session_state;
pub mod stream;
mod throttle;
pub mod tool_images;
pub mod turn_rows;
pub mod turn_window;

pub use capabilities::{
    DEFAULT_HEARTBEAT_INTERVAL_MS, compaction_notification, cursor_notification,
    heartbeat_notification, mainframe_capabilities, queue_state_notification, resync_notification,
    retry_status_notification, transcript_cleared_notification,
};
pub use client_options::{ClientOptions, OptInNotification};
pub use connection::{
    DaemonInfo, DispatchOutcome, dispatch_with_prompt, initialize_required, initialize_too_late,
};
pub use encoder::delta::EncodedDelta;
pub use encoder::{EncodedItem, ItemRole, encode};
pub use gate_registry::{AnswerOutcome, GateRegistry};
pub use gates::{
    GateAnswerError, GateKind, deny as deny_gate, gate_request_id, parse_reply as parse_gate_reply,
    present as present_gate,
};
pub use prompt::{PromptAcceptance, PromptError, PromptPort};
pub use replay_batch::{REPLAY_BATCH_MAX_UPDATES, replay_batch_notifications};
pub use replay_previews::{FULL_RESULT_CONTAINERS, PREVIEW_BYTES, preview_ids, preview_item};
pub use resume::{
    ItemCount, ReplayCursor, ResumeOptions, ResumePort, ResumeReplay, dispatch_resume,
    dispatch_resume_with, set_item_count,
};
pub use revision_log::{RecordOutcome, ReplayPlan, RevisionLog};
pub use session_state::SessionState;
pub use stream::SessionStream;
pub use throttle::{Throttle, ThrottledFrame};

#[cfg(test)]
mod history_around_steps_tests;
#[cfg(test)]
mod history_around_tests;
