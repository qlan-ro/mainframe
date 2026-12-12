//! Which turn an interrupt's SIGINT fallback may stop.
use serde_json::Value;

use super::Quiescence;

impl Quiescence {
    pub(crate) fn prompt_written(&mut self, uuid: Option<&str>) {
        self.pending_prompts.push(uuid.map(str::to_owned));
    }

    /// The CLI reported this command cancelled, so it starts no turn. A
    /// command we cannot match may be a prompt written without a uuid, so
    /// those are dropped too: the fallback then spares a turn it cannot name.
    pub(crate) fn prompt_cancelled(&mut self, uuid: Option<&str>) {
        let ours = uuid.is_some_and(|id| {
            let mut all = self.pending_prompts.iter();
            let mut targets = self.fallback_prompts.iter().flatten();
            all.any(|p| p.as_deref() == Some(id)) || targets.any(|p| p.as_deref() == Some(id))
        });
        let kept = |p: &Option<String>| match p {
            Some(p) => Some(p.as_str()) != uuid,
            None => ours,
        };
        self.pending_prompts.retain(kept);
        if let Some(targets) = &mut self.fallback_prompts {
            targets.retain(kept);
        }
    }

    /// Applies a `command_lifecycle` event; never a reason to wake the queue.
    pub(super) fn command_lifecycle(&mut self, event: &Value) -> bool {
        if event.get("state").and_then(Value::as_str) == Some("cancelled") {
            self.prompt_cancelled(event.get("command_uuid").and_then(Value::as_str));
        }
        false
    }

    /// Arms the fallback for an interrupt sent now: the running turn, else
    /// the one the pending prompts start.
    pub(crate) fn interrupt_target(&mut self) -> Option<u64> {
        if self.turn_running {
            self.fallback_prompts = None;
            return Some(self.turns);
        }
        if self.pending_prompts.is_empty() {
            return None;
        }
        self.fallback_prompts = Some(self.pending_prompts.clone());
        Some(self.turns + 1)
    }

    /// Whether the fallback armed for `turn` may signal now: that turn runs
    /// and, if it was a prompt's, not every such prompt was cancelled.
    pub(crate) fn fallback_applies(&self, turn: u64) -> bool {
        self.turn_running
            && self.turns == turn
            && self.fallback_prompts.as_ref().is_none_or(|p| !p.is_empty())
    }
}
