use super::*;

impl SessionSinkImpl {
    pub(super) fn handle_permission(&self, request: ControlRequest, agent: Option<&str>) {
        let mut permissions = self.permissions.lock_recover();
        if let Some(agent) = agent {
            permissions.set_apart(&self.chat_id, &request.request_id, agent);
        }
        permissions.enqueue(&self.chat_id, request);
        drop(permissions);
        self.raise_waiting();
    }

    pub(super) fn raise_waiting(&self) {
        let events = self.shared.gates_changed(&self.chat_id, false);
        let raised = !events.is_empty();
        self.publish_gates(events, raised);
    }

    pub(super) fn handle_permission_cancelled(&self, request_id: &str) {
        let (outcome, shown) = {
            let mut permissions = self.permissions.lock_recover();
            let shown = permissions.is_raised(&self.chat_id, request_id);
            (permissions.cancel(&self.chat_id, request_id), shown)
        };
        if outcome == CancelOutcome::Unknown {
            debug!(
                chat_id = self.chat_id,
                request_id, "permission cancel for an unknown or already-resolved request"
            );
            return;
        }
        self.notify_surface(ChatSurfaceEvent::GateResolved {
            chat_id: self.chat_id.clone(),
            request_id: request_id.to_string(),
        });
        if !shown {
            self.shared.remember_asked(&self.chat_id);
            return;
        }
        // A request a Stop holds is settled by that Stop, which decides the turn.
        let turn_goes_on = outcome == CancelOutcome::Waiting;
        let events = self.shared.gates_changed(&self.chat_id, turn_goes_on);
        self.publish_gates(events, true);
    }

    /// The turn ended: the requests still waiting on it are settled, while
    /// those of work running apart from it stay open.
    pub(super) fn settle_turn_gates(&self) {
        let turn = self.shared.turn_requests(&self.chat_id);
        let settled = {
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
        let events = self.shared.raise_due(&self.chat_id);
        let raised = !events.is_empty();
        self.publish_gates(events, raised);
    }
}
