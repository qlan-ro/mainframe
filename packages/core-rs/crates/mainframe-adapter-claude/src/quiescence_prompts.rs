//! Which turn an interrupt's SIGINT fallback may stop.
use super::Quiescence;

impl Quiescence {
    pub(crate) fn prompt_written(&mut self, uuid: Option<&str>) {
        self.pending_prompts.push(uuid.map(str::to_owned));
    }

    /// The CLI confirmed it dropped this queued prompt, so it starts no turn.
    pub(crate) fn prompt_cancelled(&mut self, uuid: &str) {
        let other = |p: &Option<String>| p.as_deref() != Some(uuid);
        self.pending_prompts.retain(other);
        if let Some(targets) = &mut self.fallback_prompts {
            targets.retain(other);
        }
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
