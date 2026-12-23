//! Checkpoint mutation + the per-frame token view.

use std::slice::from_ref;
use std::sync::Arc;

use serde_json::Value;

use crate::domain::{Step, TOKEN_STEP_TRIGGER, find_step_by_id};
use crate::ports::Clock;
use crate::store::{AutomationCheckpoint, RunTriggerKind, StepStatus};
use crate::tokens::{Scope, TokenValue};

/// Per-scope walk context: `ref_suffix` turns a plain step id into its
/// checkpoint stepRef (`#<i>` chained for nested Repeats); `current_items`
/// is the Repeat iteration stack `current` resolves against (innermost last).
#[derive(Clone, Default)]
pub(crate) struct WalkFrame {
    pub ref_suffix: String,
    pub current_items: Vec<TokenValue>,
}

impl WalkFrame {
    /// One Repeat iteration deeper: `#<i>` chains onto the suffix and the
    /// item joins the `current` stack.
    pub(crate) fn iteration(&self, index: usize, item: TokenValue) -> WalkFrame {
        let mut current_items = self.current_items.clone();
        current_items.push(item);
        WalkFrame {
            ref_suffix: format!("{}#{index}", self.ref_suffix),
            current_items,
        }
    }

    /// Just the suffix `iteration` would produce, without cloning `item`
    /// into a full frame — the concurrent scheduler checks far more indices
    /// than it ever admits, and a `TokenValue` clone per check added up.
    pub(crate) fn iteration_suffix(&self, index: usize) -> String {
        format!("{}#{index}", self.ref_suffix)
    }

    /// One condition-loop pass deeper. Same `#<i>` suffixing as `iteration`,
    /// but the `current` stack is left alone: a condition loop has no item, and
    /// pushing a placeholder would make `⟨current⟩` resolve inside it — either
    /// to nonsense, or shadowing the enclosing Repeat's real item.
    pub(crate) fn pass(&self, index: usize) -> WalkFrame {
        WalkFrame {
            ref_suffix: format!("{}#{index}", self.ref_suffix),
            current_items: self.current_items.clone(),
        }
    }
}

/// Whether any of `steps`, or a step nested in them, left an entry in the frame
/// `ref_suffix` or deeper.
pub(crate) fn has_begun(
    checkpoint: &AutomationCheckpoint,
    steps: &[Step],
    ref_suffix: &str,
) -> bool {
    entries_within(checkpoint, steps, ref_suffix)
        .next()
        .is_some()
}

/// Where a walk of `steps` picks up. Steps run in order, so the ones before the
/// last that began are finished. A block among them may have left no entry, and
/// asking it again could change its mind. A run parked before this rule existed can
/// hold an open step behind a finished one, so an open step comes first.
pub(crate) fn resume_step(
    checkpoint: &AutomationCheckpoint,
    steps: &[Step],
    ref_suffix: &str,
) -> usize {
    let is_open = |step: &Step| {
        entries_within(checkpoint, from_ref(step), ref_suffix).any(|(_, status)| open(status))
    };
    let begun = |step: &Step| has_begun(checkpoint, from_ref(step), ref_suffix);
    let resumed = steps.iter().position(is_open);
    resumed
        .or_else(|| steps.iter().rposition(begun))
        .unwrap_or(0)
}

/// `resume_step` for the passes of a loop over `steps`; `None` before the first.
pub(crate) fn resume_pass(
    checkpoint: &AutomationCheckpoint,
    steps: &[Step],
    ref_suffix: &str,
) -> Option<usize> {
    let passes: Vec<(usize, StepStatus)> = entries_within(checkpoint, steps, ref_suffix)
        .filter_map(|(deeper, status)| Some((deeper.split('#').nth(1)?.parse().ok()?, status)))
        .collect();
    let opened = passes.iter().filter(|(_, status)| open(*status));
    let first_open = opened.map(|(pass, _)| *pass).min();
    first_open.or_else(|| passes.iter().map(|(pass, _)| *pass).max())
}

fn open(status: StepStatus) -> bool {
    matches!(status, StepStatus::Waiting | StepStatus::Running)
}

/// The entries of `steps` in this frame: how much deeper than `ref_suffix` each
/// one sits (empty, or `#<i>…`), and its status.
fn entries_within<'c>(
    checkpoint: &'c AutomationCheckpoint,
    steps: &'c [Step],
    ref_suffix: &'c str,
) -> impl Iterator<Item = (&'c str, StepStatus)> {
    checkpoint
        .steps
        .iter()
        .filter_map(move |(step_ref, entry)| {
            let at = step_ref.find('#').unwrap_or(step_ref.len());
            let deeper = step_ref[at..].strip_prefix(ref_suffix)?;
            let inside = deeper.is_empty() || deeper.starts_with('#');
            (inside && find_step_by_id(steps, &entry.step_id).is_some())
                .then_some((deeper, entry.status))
        })
}

/// Builds the frame's flat token scope: trigger payload keys, every plain-ref
/// entry's outputs, the entries of this frame and of every frame around it under
/// their plain id (other iterations and deeper-nested entries stay invisible),
/// and the innermost `current` item.
pub(crate) fn build_scope(
    checkpoint: &AutomationCheckpoint,
    frame: &WalkFrame,
    clock: Arc<dyn Clock>,
) -> Scope {
    let mut scope = Scope::new(clock);
    bind_trigger_tokens(&mut scope, checkpoint);
    for (step_ref, entry) in &checkpoint.steps {
        let Some(plain_id) = visible_plain_id(step_ref, &frame.ref_suffix) else {
            continue;
        };
        let Some(outputs) = &entry.outputs else {
            continue;
        };
        for (output, value) in outputs {
            if let Some(token_value) = TokenValue::from_json(value) {
                scope.bind(plain_id, output, token_value);
            }
        }
    }
    if let Some(item) = frame.current_items.last() {
        scope.set_current(item.clone());
    }
    scope
}

/// Trigger-token exposure (domain `trigger_tokens`): a webhook delivery is one
/// `payload` object token (fields dig in — `⟨PR URL⟩` = `payload.pull_request
/// .html_url`); an event trigger spreads its flat `{result, chatId}` bag;
/// schedule/manual produce none.
fn bind_trigger_tokens(scope: &mut Scope, checkpoint: &AutomationCheckpoint) {
    let Some(payload) = &checkpoint.trigger.payload else {
        return;
    };
    match checkpoint.trigger.kind {
        RunTriggerKind::Webhook => {
            if let Some(token_value) = TokenValue::from_json(payload) {
                scope.bind(TOKEN_STEP_TRIGGER, "payload", token_value);
            }
        }
        _ => {
            if let Value::Object(fields) = payload {
                for (key, value) in fields {
                    if let Some(token_value) = TokenValue::from_json(value) {
                        scope.bind(TOKEN_STEP_TRIGGER, key, token_value);
                    }
                }
            }
        }
    }
}

/// The plain step id a checkpoint ref is visible under in this frame, if any.
fn visible_plain_id<'r>(step_ref: &'r str, ref_suffix: &str) -> Option<&'r str> {
    let (plain_id, entry_suffix) = match step_ref.find('#') {
        Some(at) => step_ref.split_at(at),
        None => (step_ref, ""),
    };
    let deeper = ref_suffix.strip_prefix(entry_suffix)?;
    (deeper.is_empty() || deeper.starts_with('#')).then_some(plain_id)
}
