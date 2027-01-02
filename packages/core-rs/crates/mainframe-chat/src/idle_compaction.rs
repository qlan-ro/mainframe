use crate::{chat_manager::ChatShared, lifecycle_manager::ChatLifecycleManager};
use mainframe_adapter_api::{AdapterSession, idle_compaction::*};
use mainframe_types::{
    chat::{ChatMessage, ChatStatus, MessageContent, MessageContentNode, ProcessState},
    sync::LockExt as _,
};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};

#[derive(Default)]
pub(crate) struct MaintenanceState {
    pub requests: Mutex<HashMap<String, NativeCompactionRequest>>,
    pub reserved: Mutex<HashSet<String>>,
    /// The input lock each move holds, so compaction stays out until it ends.
    moves: Mutex<HashMap<String, std::sync::Weak<tokio::sync::Mutex<()>>>>,
}

impl MaintenanceState {
    pub fn active(&self, chat_id: &str) -> bool {
        self.reserved.lock_recover().contains(chat_id)
    }
    pub fn begin_move(&self, chat_id: &str, lock: &Arc<tokio::sync::Mutex<()>>) {
        let lock = Arc::downgrade(lock);
        self.moves.lock_recover().insert(chat_id.to_owned(), lock);
    }
    /// Whether a move may still hold the chat's input lock.
    pub fn moving(&self, chat_id: &str) -> bool {
        self.unless_moving(chat_id, || ()).is_none()
    }
    /// Runs `work` unless the chat moves, and lets no move begin meanwhile.
    pub fn unless_moving<T>(&self, chat_id: &str, work: impl FnOnce() -> T) -> Option<T> {
        let mut moves = self.moves.lock_recover();
        let lock = moves.get(chat_id).and_then(std::sync::Weak::upgrade);
        let held = lock.is_some_and(|lock| lock.try_lock().is_err());
        if held {
            return None;
        }
        moves.remove(chat_id);
        Some(work())
    }
    /// A provider turn outranks the reservation: its events are kept from here
    /// on, and a compaction not yet dispatched is not sent into it.
    pub fn yield_to_turn(&self, chat_id: &str) -> bool {
        self.reserved.lock_recover().remove(chat_id)
    }
    pub fn matches(&self, chat_id: &str, metadata: &CompactionMetadata) -> bool {
        self.requests.lock_recover().get(chat_id).is_some_and(|r| {
            r.id == metadata.request_id && r.session_generation == metadata.session_generation
        })
    }
    pub fn finish(&self, chat_id: &str, request: &NativeCompactionRequest) {
        let mut requests = self.requests.lock_recover();
        if requests.get(chat_id) == Some(request) {
            requests.remove(chat_id);
        }
    }
}

struct RegisteredRequest<'a> {
    maintenance: &'a MaintenanceState,
    chat_id: &'a str,
    request: &'a NativeCompactionRequest,
}

impl Drop for RegisteredRequest<'_> {
    fn drop(&mut self) {
        self.maintenance.finish(self.chat_id, self.request);
    }
}

#[derive(Clone)]
pub(crate) struct IdleCompactor {
    pub shared: Arc<ChatShared>,
    pub lifecycle: Arc<ChatLifecycleManager>,
    pub timing_override: Option<CompactionTiming>,
    pub now: Arc<dyn Fn() -> i64 + Send + Sync>,
}

impl IdleCompactor {
    pub async fn evaluate(&self, chat_id: &str) {
        if !self.enabled().await {
            return;
        }
        let Some(claim) = self.lifecycle.try_claim_maintenance(chat_id) else {
            return;
        };
        let Some((session, run)) = self.eligible(chat_id, (self.now)()) else {
            return;
        };
        let Some(request) = self.claim_run(chat_id, &session, &run) else {
            return;
        };
        let boundaries = self.boundary_count(chat_id);
        self.shared
            .maintenance
            .requests
            .lock_recover()
            .insert(chat_id.to_owned(), request.clone());
        let _registered = RegisteredRequest {
            maintenance: &self.shared.maintenance,
            chat_id,
            request: &request,
        };
        if !self.enabled().await || !self.dispatch_eligible(chat_id, &request) {
            return;
        }
        match session.native_compact(request.clone()).await {
            Ok(metadata) => {
                self.correlate_legacy(chat_id, &session, metadata, boundaries)
                    .await;
                // Usage reports are ignored under the claim, and no turn follows to send one.
                drop(claim);
                session.refresh_context_usage();
            }
            Err(_) => tracing::warn!(chat_id, "idle compaction request failed"),
        }
    }

    async fn enabled(&self) -> bool {
        mainframe_services::settings::read_setting(
            self.shared.deps.settings(),
            "general",
            "idleCompaction.enabled",
        )
        .await
        .as_deref()
            == Some("true")
    }

    fn dispatch_eligible(&self, chat_id: &str, request: &NativeCompactionRequest) -> bool {
        let Some((session, run)) =
            self.eligible_for_claim(chat_id, (self.now)(), Some(&request.id))
        else {
            return false;
        };
        let Some(cell) = self.shared.active(chat_id) else {
            return false;
        };
        let active = cell.lock_recover().clone();
        self.shared.maintenance.active(chat_id)
            && session.id() == request.session_generation
            && active
                .session
                .as_ref()
                .is_some_and(|s| s.id() == request.session_generation)
            && self.session_due(&session, &active.chat, (self.now)(), &run)
    }

    fn claim_run(
        &self,
        chat_id: &str,
        session: &Arc<dyn AdapterSession>,
        run: &mainframe_db::idle_compaction::RealRun,
    ) -> Option<NativeCompactionRequest> {
        let request = NativeCompactionRequest {
            id: format!("idle-compact:{chat_id}:{}", run.generation),
            session_generation: session.id().to_owned(),
            origin: CompactionOrigin::Idle,
            command_uuid: command_uuid(),
        };
        match self
            .shared
            .deps
            .idle_run_claim(chat_id, &run.generation, &request)
        {
            Ok(true) => {}
            Ok(false) => return None,
            Err(_) => {
                tracing::warn!(chat_id, "idle compaction claim persistence failed");
                return None;
            }
        }
        Some(request)
    }
}

fn safe_tail(history: &[ChatMessage]) -> bool {
    let Some(last) = history.iter().rev().find(|m| !m.content.is_empty()) else {
        return false;
    };
    if last.content.iter().any(|c| {
        matches!(
            c,
            MessageContent::Node(MessageContentNode::Compaction { .. })
        )
    }) {
        return false;
    }
    let mut tools = HashSet::new();
    for message in history {
        for content in &message.content {
            match content {
                MessageContent::Node(MessageContentNode::ToolUse { id, .. }) => {
                    tools.insert(id.as_str());
                }
                MessageContent::Node(MessageContentNode::ToolResult { tool_use_id, .. }) => {
                    tools.remove(tool_use_id.as_str());
                }
                _ => {}
            }
        }
    }
    tools.is_empty()
}

fn command_uuid() -> String {
    let hex: Vec<char> = "0123456789abcdef".chars().collect();
    let value = nanoid::nanoid!(32, &hex);
    format!(
        "{}-{}-4{}-8{}-{}",
        &value[..8],
        &value[8..12],
        &value[13..16],
        &value[17..20],
        &value[20..]
    )
}

mod eligibility;

mod legacy;
