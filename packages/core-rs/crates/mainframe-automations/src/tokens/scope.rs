//! Token scope with parent-chain Repeat isolation: a Repeat iteration is a
//! child scope carrying its own `current` item; bindings made inside it die
//! with it, while everything above stays visible.

use std::collections::HashMap;
use std::sync::Arc;

use chrono::{FixedOffset, SecondsFormat, Utc};

use crate::domain::{TOKEN_STEP_BUILTIN, TokenRef};
use crate::ports::Clock;

use super::value::TokenValue;

pub struct Scope<'a> {
    parent: Option<&'a Scope<'a>>,
    clock: Option<Arc<dyn Clock>>,
    bindings: HashMap<(String, String), TokenValue>,
}

impl Scope<'_> {
    pub fn root(clock: Arc<dyn Clock>) -> Scope<'static> {
        Scope {
            parent: None,
            clock: Some(clock),
            bindings: HashMap::new(),
        }
    }

    /// Binds a named output into THIS scope level — the interpreter binds
    /// trigger tokens and step outputs where they were produced.
    pub fn bind(&mut self, step_id: &str, output: &str, value: TokenValue) {
        self.bindings
            .insert((step_id.to_string(), output.to_string()), value);
    }

    /// A Repeat iteration: sees everything above, owns `current`, and drops
    /// its own bindings when the iteration ends.
    #[cfg(test)]
    pub(crate) fn child_iteration(&self, item: TokenValue) -> Scope<'_> {
        let mut iteration = Scope {
            parent: Some(self),
            clock: None,
            bindings: HashMap::new(),
        };
        iteration.bind(crate::domain::TOKEN_STEP_CURRENT, "item", item);
        iteration
    }

    /// Resolves a token to its raw typed value; `None` means unset (renders
    /// as '' and compares as false — never an error).
    pub fn resolve(&self, token: &TokenRef) -> Option<TokenValue> {
        let base = match token.step_id.as_str() {
            TOKEN_STEP_BUILTIN => self.builtin(&token.output),
            _ => self.lookup(&token.step_id, &token.output),
        }?;
        match &token.field {
            Some(field) => dig(&base, field),
            None => Some(base),
        }
    }

    fn lookup(&self, step_id: &str, output: &str) -> Option<TokenValue> {
        let key = (step_id.to_string(), output.to_string());
        match self.bindings.get(&key) {
            Some(value) => Some(value.clone()),
            None => self.parent.and_then(|p| p.lookup(step_id, output)),
        }
    }

    fn builtin(&self, output: &str) -> Option<TokenValue> {
        let now = self.clock_now()?;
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
    pub(crate) fn local_offset(&self) -> Option<FixedOffset> {
        Some(*self.clock_now()?.offset())
    }

    fn clock_now(&self) -> Option<chrono::DateTime<FixedOffset>> {
        match &self.clock {
            Some(clock) => Some(clock.now()),
            None => self.parent.and_then(|p| p.clock_now()),
        }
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
