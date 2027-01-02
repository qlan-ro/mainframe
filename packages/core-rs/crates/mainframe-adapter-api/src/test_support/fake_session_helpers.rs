//! Constructors and probes for [`FakeSession`], kept apart from the double so
//! that file stays under the length ceiling.
use std::sync::Arc;
use std::sync::atomic::Ordering;

use mainframe_types::adapter::{AdapterProcess, AdapterProcessStatus};
use mainframe_types::sync::LockExt as _;

use super::FakeSession;
use crate::adapter::InputQuiescence;
use crate::{AdapterError, AdapterSession as _, BoxFuture};

pub(super) fn ok<'a>() -> BoxFuture<'a, Result<(), AdapterError>> {
    Box::pin(async { Ok(()) })
}

pub(super) fn err<'a, T: Send + 'a>(msg: &str) -> BoxFuture<'a, Result<T, AdapterError>> {
    let msg = msg.to_string();
    Box::pin(async move { Err(AdapterError::Message(msg)) })
}

impl FakeSession {
    pub(super) fn process(&self) -> AdapterProcess {
        AdapterProcess {
            id: self.id().to_string(),
            adapter_id: self.adapter_id().to_string(),
            chat_id: "c1".to_string(),
            pid: 1,
            status: AdapterProcessStatus::Running,
            project_path: "/tmp".to_string(),
            model: None,
        }
    }

    pub(super) fn quiescence(&self) -> InputQuiescence {
        if self.works.load(Ordering::SeqCst) {
            InputQuiescence::Busy
        } else {
            InputQuiescence::Quiet
        }
    }

    pub(super) async fn spawn_failure(&self, errno: i32) -> AdapterError {
        if let Some(gate) = &self.spawn_failure_gate
            && let Ok(permit) = gate.acquire().await
        {
            permit.forget();
        }
        std::io::Error::from_raw_os_error(errno).into()
    }

    pub fn spawned() -> Self {
        Self {
            spawned: true,
            set_model_ok: true,
            set_permission_mode_ok: true,
            set_plan_mode_ok: true,
            ..Self::default()
        }
    }

    pub fn with_activity(spawned: bool, activity: Option<i64>) -> Arc<Self> {
        Arc::new(Self {
            spawned,
            activity,
            ..Self::default()
        })
    }

    pub fn kills(&self) -> usize {
        self.kill_count.load(Ordering::SeqCst)
    }

    /// Bump "last activity" to `ts` — see `activity_override`.
    pub fn bump_activity(&self, ts: i64) {
        *self.activity_override.lock_recover() = Some(ts);
    }
}
