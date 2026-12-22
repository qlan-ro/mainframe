//! The compaction this session reports live, under one id from its start to its
//! end, and the notices it raises. Idle maintenance reports neither.

use super::*;
use crate::chat_surface::CompactionEnd;
use mainframe_types::acp::update::Notice;
use mainframe_types::compaction::LIVE_COMPACTION_ID_KEY;

/// A compaction this session reported started, in the turn that was running
/// then, so a boundary in a later turn never completes it.
pub(super) struct LiveCompaction {
    id: String,
    turn: Option<i64>,
}

impl SessionSinkImpl {
    fn current_turn(&self) -> Option<i64> {
        self.shared
            .active(&self.chat_id)
            .and_then(|cell| cell.lock_recover().turn_started_at)
    }

    fn compaction(&self, phase: CompactionPhase) {
        self.notify_surface(ChatSurfaceEvent::Compaction {
            chat_id: self.chat_id.clone(),
            phase,
        });
    }

    pub(super) fn handle_compact_start(&self) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let turn = self.current_turn();
        let id = {
            let mut live = self.live_compaction.lock_recover();
            if live.as_ref().is_some_and(|live| live.turn == turn) {
                return;
            }
            let id = format!("cmp_{}", nanoid::nanoid!());
            *live = Some(LiveCompaction {
                id: id.clone(),
                turn,
            });
            id
        };
        self.compaction(CompactionPhase::Started { id });
    }

    pub(super) fn handle_compact(&self, vendor_id: Option<&str>) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let turn = self.current_turn();
        let live = self
            .live_compaction
            .lock_recover()
            .take()
            .filter(|live| live.turn == turn)
            .map(|live| live.id);
        let metadata = live.as_ref().map(|id| {
            HashMap::from([(
                LIVE_COMPACTION_ID_KEY.to_string(),
                serde_json::Value::String(id.clone()),
            )])
        });
        let message = self.transient_with_id(
            ChatMessageType::System,
            vec![MessageContent::Node(MessageContentNode::Compaction {
                compaction: None,
                parent_tool_use_id: None,
            })],
            metadata,
            vendor_id.map(str::to_string),
        );
        self.messages.lock_recover().append(&self.chat_id, message);
        self.compaction(CompactionPhase::Completed { id: live });
        self.emit_display();
    }

    /// A Stop pending for the chat makes the end a cancellation.
    pub(super) fn handle_compact_reset(&self) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let Some(live) = self.live_compaction.lock_recover().take() else {
            return;
        };
        let cancelled = self.force_stopping.load(Ordering::Relaxed)
            || self
                .permissions
                .lock_recover()
                .is_interrupted(&self.chat_id);
        let end = if cancelled {
            CompactionEnd::Cancelled
        } else {
            CompactionEnd::Failed
        };
        self.compaction(CompactionPhase::Ended { id: live.id, end });
    }

    /// The turn ended: the facade hub ends a compaction it still shows by the
    /// turn's stop reason, so this session only forgets its own.
    pub(super) fn forget_live_compaction(&self) {
        self.live_compaction.lock_recover().take();
    }

    pub(super) fn handle_notice(&self, notice: Notice) {
        if self.shared.maintenance.active(&self.chat_id) || notice.title.trim().is_empty() {
            return;
        }
        self.notify_surface(ChatSurfaceEvent::Notice {
            chat_id: self.chat_id.clone(),
            notice,
        });
    }
}
