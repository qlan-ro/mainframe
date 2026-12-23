//! The flat token scope one walk frame resolves against. The interpreter builds
//! a fresh one per frame, so what an iteration may see is decided there.

use std::collections::HashMap;
use std::sync::Arc;

use chrono::{FixedOffset, SecondsFormat, Utc};

use crate::domain::{TOKEN_STEP_BUILTIN, TOKEN_STEP_CURRENT, TokenRef};
use crate::ports::Clock;

use super::value::TokenValue;

pub struct Scope {
    clock: Arc<dyn Clock>,
    bindings: HashMap<(String, String), TokenValue>,
    current_item: Option<TokenValue>,
}

impl Scope {
    pub fn new(clock: Arc<dyn Clock>) -> Self {
        Self {
            clock,
            bindings: HashMap::new(),
            current_item: None,
        }
    }

    pub fn bind(&mut self, step_id: &str, output: &str, value: TokenValue) {
        self.bindings
            .insert((step_id.to_string(), output.to_string()), value);
    }

    /// The innermost Repeat item, read as `current`.
    pub(crate) fn set_current(&mut self, item: TokenValue) {
        self.current_item = Some(item);
    }

    /// Resolves a token to its raw typed value; `None` means unset (renders
    /// as '' and compares as false — never an error).
    pub fn resolve(&self, token: &TokenRef) -> Option<TokenValue> {
        let base = match token.step_id.as_str() {
            TOKEN_STEP_BUILTIN => self.builtin(&token.output),
            TOKEN_STEP_CURRENT => self.current_item.clone(),
            _ => self
                .bindings
                .get(&(token.step_id.clone(), token.output.clone()))
                .cloned(),
        }?;
        match &token.field {
            Some(field) => dig(&base, field),
            None => Some(base),
        }
    }

    fn builtin(&self, output: &str) -> Option<TokenValue> {
        let now = self.clock.now();
        match output {
            // Local calendar date.
            "today" => Some(TokenValue::Text(now.format("%Y-%m-%d").to_string())),
            // UTC instant, JS `toISOString()` form (millis + literal Z).
            "now" => Some(TokenValue::Text(
                now.with_timezone(&Utc)
                    .to_rfc3339_opts(SecondsFormat::Millis, true),
            )),
            _ => None,
        }
    }

    /// The zone a date without an offset is read in.
    pub(crate) fn local_offset(&self) -> FixedOffset {
        *self.clock.now().offset()
    }
}

/// Dot-path descent: records by key, lists by integer index; any miss along the
/// way resolves to `None`, never an error.
pub(crate) fn dig(value: &TokenValue, field: &str) -> Option<TokenValue> {
    let mut cursor = value.clone();
    for key in field.split('.') {
        cursor = match cursor {
            TokenValue::Record(entries) => entries.get(key)?.clone(),
            TokenValue::List(items) => items.get(key.parse::<usize>().ok()?)?.clone(),
            _ => return None,
        };
    }
    Some(cursor)
}
