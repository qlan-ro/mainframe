//! The kinds of request an agent can wait on.

use crate::grok::{events, plan, question};
use serde_json::{Value, json};

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Permission,
    Form,
    Questions,
    Plan,
}

impl Kind {
    pub fn of(method: &str) -> Option<Self> {
        Some(match method {
            "session/request_permission" => Self::Permission,
            "elicitation/create" => Self::Form,
            _ => match events::method(method)? {
                question::METHOD => Self::Questions,
                plan::METHOD => Self::Plan,
                _ => return None,
            },
        })
    }
    pub fn cancelled(self) -> Value {
        match self {
            Self::Permission => json!({"outcome":{"outcome":"cancelled"}}),
            Self::Form => json!({"action":"cancel"}),
            Self::Questions => json!({"outcome":"cancelled"}),
            Self::Plan => plan::cancelled(),
        }
    }
}
