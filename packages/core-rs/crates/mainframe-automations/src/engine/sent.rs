//! What an action step sent, kept for the run view without any stored credential value.

use std::mem::take;

use mainframe_types::automation::{
    AutomationMissingValue as MissingValue, AutomationSentField as SentField,
    AutomationSentPart as SentPart,
};
use serde_json::{Map, Value};

use crate::credentials::{Credentials, SecretMask};
use crate::domain::{ChipPart, RunActionStep, TokenRef};
use crate::store::CheckpointStep;
use crate::tokens::{NameMap, Piece, Scope, render_pieces};

use super::VerbContext;
use super::run_action_verb::RunActionVerb;

const FIELD_MAX_BYTES: usize = 16 * 1024;
const NOT_KEPT: &str =
    "This result was not kept. A stored credential could not be read, so it could not be checked.";

impl RunActionVerb {
    /// Keeps what a failed action sent, and returns its error without stored values. When a stored
    /// value cannot be read, nobody can tell whether it was sent, so nothing is kept.
    pub(super) async fn keep_sent(
        &self,
        step: &RunActionStep,
        error: &str,
        used: Option<&Credentials>,
        ctx: &VerbContext<'_>,
    ) -> String {
        let stored = match self.credentials.all().await {
            Ok(stored) => stored,
            Err(err) => {
                tracing::warn!(run_id = ctx.run_id, error = %err, "what a failed step sent is not kept");
                return SecretMask::new(used).text(error);
            }
        };
        let mask = SecretMask::new(stored.iter().chain(used));
        let sent = sent_fields(step, ctx.scope, ctx.names, &mask);
        self.stamp(ctx, move |entry| entry.sent = sent).await;
        mask.text(error)
    }

    /// `None` when `outputs` hold no stored value. When one cannot be read, nobody can tell, so a
    /// sentence takes their place.
    pub(crate) async fn masked_outputs(
        &self,
        outputs: &Map<String, Value>,
        used: Option<&Credentials>,
        run_id: &str,
    ) -> Option<Map<String, Value>> {
        let stored = match self.credentials.all().await {
            Ok(stored) => stored,
            Err(err) => {
                tracing::warn!(run_id, error = %err, "a step's result is not kept");
                return Some(Map::from_iter([("result".to_string(), NOT_KEPT.into())]));
            }
        };
        let mask = SecretMask::new(stored.iter().chain(used));
        let Value::Object(masked) = mask.json(&Value::Object(outputs.clone())) else {
            return None;
        };
        (masked != *outputs).then_some(masked)
    }

    /// Writes onto the `running` entry, which the walk's own commit then keeps.
    pub(super) async fn stamp(
        &self,
        ctx: &VerbContext<'_>,
        change: impl FnOnce(&mut CheckpointStep) + Send + 'static,
    ) {
        let step_ref = ctx.step_ref.to_string();
        let write = self.runs.patch_checkpoint(ctx.run_id, move |checkpoint| {
            if let Some(entry) = checkpoint.steps.get_mut(&step_ref) {
                change(entry);
            }
        });
        if let Err(err) = write.await {
            tracing::warn!(run_id = ctx.run_id, error = %err, "could not keep what a step sent");
        }
    }
}

fn sent_fields(
    step: &RunActionStep,
    scope: &Scope<'_>,
    names: &NameMap,
    mask: &SecretMask,
) -> Vec<SentField> {
    // A script's own `$name` belongs to the shell.
    let no_names = NameMap::new();
    let fields = step.params.iter().map(|(key, text)| {
        let is_script = step.action_id == "run_command" && key == "script";
        let names = if is_script { &no_names } else { names };
        SentField {
            key: key.clone(),
            parts: masked_parts(text, scope, names, mask),
        }
    });
    fields.filter(|field| !field.parts.is_empty()).collect()
}

/// Masks the text as a whole, because a value can be put together from several parts.
fn masked_parts(
    text: &[ChipPart],
    scope: &Scope<'_>,
    names: &NameMap,
    mask: &SecretMask,
) -> Vec<SentPart> {
    let mut whole = String::new();
    let mut gaps = Vec::new();
    for piece in render_pieces(text, scope, names) {
        match piece {
            Piece::Text(text) => whole.push_str(&text),
            Piece::Missing(token) => gaps.push((whole.len(), token)),
        }
    }
    let mut out = Parts::default();
    let mut gaps = gaps.into_iter().peekable();
    let mut cursor = 0;
    let end = whole.len();
    for (range, hidden) in mask
        .ranges(&whole)
        .into_iter()
        .map(|range| (range, true))
        .chain([(end..end, false)])
    {
        while let Some((at, token)) = gaps.next_if(|(at, _)| *at <= range.start) {
            out.text(&whole[cursor..at]);
            out.empty(token);
            cursor = at;
        }
        out.text(&whole[cursor..range.start]);
        if hidden {
            out.text(crate::credentials::MASK);
        }
        cursor = range.end;
        while let Some((_, token)) = gaps.next_if(|(at, _)| *at < range.end) {
            out.empty(token);
        }
    }
    out.finish()
}

#[derive(Default)]
struct Parts {
    text: String,
    done: Vec<SentPart>,
    bytes: usize,
}

impl Parts {
    fn text(&mut self, text: &str) {
        let left = FIELD_MAX_BYTES.saturating_sub(self.bytes);
        self.bytes += text.len();
        if text.len() <= left {
            self.text.push_str(text);
        } else if left > 0 {
            self.text.push_str(&text[..text.floor_char_boundary(left)]);
            self.text.push('…');
        }
    }

    fn empty(&mut self, token: TokenRef) {
        self.flush();
        self.done.push(SentPart::Empty {
            empty: MissingValue {
                step_id: token.step_id,
                name: token.field.unwrap_or(token.output),
            },
        });
    }

    fn flush(&mut self) {
        if !self.text.is_empty() {
            self.done.push(SentPart::Text(take(&mut self.text)));
        }
    }

    fn finish(mut self) -> Vec<SentPart> {
        self.flush();
        self.done
    }
}

#[cfg(test)]
#[path = "sent_tests.rs"]
pub(super) mod tests;
