use super::*;

impl SessionSinkImpl {
    pub(super) fn handle_permission(&self, request: ControlRequest) {
        let is_first = self
            .permissions
            .lock_recover()
            .enqueue(&self.chat_id, request.clone());
        if is_first {
            self.notify_surface(self.shared.gate_raised(&self.chat_id, request.clone()));
            if let Some(cell) = self.shared.active(&self.chat_id) {
                let chat = cell.lock_recover().chat.clone();
                self.shared
                    .emit(DaemonEvent::ChatUpdated { chat, reason: None });
            }
            self.shared
                .permission_push(&self.chat_id, &request.tool_name);
        }
    }

    pub(super) fn handle_permission_cancelled(&self, request_id: &str) {
        let outcome = self
            .permissions
            .lock_recover()
            .cancel(&self.chat_id, request_id);

        let was_front = matches!(outcome, CancelOutcome::Front { .. });
        let next = match outcome {
            CancelOutcome::Unknown => {
                debug!(
                    chat_id = self.chat_id,
                    request_id, "permission cancel for an unknown or already-resolved request"
                );
                return;
            }
            CancelOutcome::Queued => None,
            CancelOutcome::Front { next } => next,
        };

        self.notify_surface(ChatSurfaceEvent::GateResolved {
            chat_id: self.chat_id.clone(),
            request_id: request_id.to_string(),
        });
        if was_front {
            let resumed = next
                .as_ref()
                .is_none_or(|next| self.shared.runs_apart(&self.chat_id, next));
            self.promote_next(next);
            if resumed {
                self.notify_surface(ChatSurfaceEvent::ForegroundResumed {
                    chat_id: self.chat_id.clone(),
                });
            }
        }
    }

    /// The turn ended: the requests still waiting on it are settled, while
    /// those of work running apart from it stay open, the first one raised
    /// when the settled ones held the front.
    pub(super) fn settle_turn_gates(&self) {
        let turn = self.shared.turn_requests(&self.chat_id);
        let (settled, exposed) = {
            let mut permissions = self.permissions.lock_recover();
            let covers = |request: &ControlRequest| turn.contains(&request.request_id);
            let withdrawal = permissions.withdraw(&self.chat_id, covers);
            permissions.settle(&self.chat_id, withdrawal)
        };
        for request_id in settled {
            self.notify_surface(ChatSurfaceEvent::GateResolved {
                chat_id: self.chat_id.clone(),
                request_id,
            });
        }
        if exposed.is_some() {
            self.promote_next(exposed);
        }
    }
}
