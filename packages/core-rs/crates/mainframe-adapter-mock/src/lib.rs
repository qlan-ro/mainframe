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

mod adapter;
mod dispatch;
mod fixture;
mod history;
pub mod mcp_call;
mod plan_mode_handler;
mod pump;
mod recorded_method;
mod session;
mod session_trait;
mod skills;
mod skills_provider;
mod task_bridge;
mod turn;

pub use adapter::MockCliAdapter;
pub use fixture::{EventDirection, RecordedEvent, RecordedFile, parse_fixture};
pub use recorded_method::RecordedMethod;
pub use session::ReplaySession;
pub use task_bridge::WorkflowSink;
