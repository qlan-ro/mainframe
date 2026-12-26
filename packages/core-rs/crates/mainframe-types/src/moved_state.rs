//! What a chat keeps on another of its owner's own workers, besides its words
//! and files. A chat handed to another person takes none of it.

use serde::{Deserialize, Serialize};

use crate::adapter::{DetectedPr, EffortLevel};
use crate::chat::{Chat, SessionTuning};
use crate::settings::ExecutionMode;
use crate::tags::TagColor;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MovedState {
    pub settings: MovedSettings,
    pub pinned: bool,
    pub tags: Vec<MovedTag>,
    pub pull_requests: Vec<DetectedPr>,
    pub bookmarks: Vec<MovedBookmark>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_key: Option<String>,
}

/// How the chat runs. The model and the tuning belong to `adapter_id`; an
/// absent one was left to the provider's defaults.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MovedSettings {
    pub adapter_id: String,
    pub permission_mode: ExecutionMode,
    pub plan_mode: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<EffortLevel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ultracode: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adaptive_thinking: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MovedTag {
    pub name: String,
    pub color: TagColor,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MovedBookmark {
    /// The copied row it marks, by position: message ids are new on the destination.
    pub row: usize,
    pub excerpt: String,
    pub turn_time: i64,
}

impl MovedState {
    /// For a chat whose worker didn't say how it ran: every action asks first.
    pub fn asking(adapter_id: &str) -> Self {
        Self {
            settings: MovedSettings::asking(adapter_id),
            pinned: false,
            tags: Vec::new(),
            pull_requests: Vec::new(),
            bookmarks: Vec::new(),
            task_key: None,
        }
    }
}

impl MovedSettings {
    fn asking(adapter_id: &str) -> Self {
        Self {
            adapter_id: adapter_id.to_owned(),
            permission_mode: ExecutionMode::Default,
            plan_mode: false,
            model: None,
            effort: None,
            fast: None,
            ultracode: None,
            adaptive_thinking: None,
        }
    }

    pub fn of(chat: &Chat) -> Self {
        let SessionTuning {
            effort,
            fast,
            ultracode,
            adaptive_thinking,
        } = chat.tuning;
        Self {
            adapter_id: chat.adapter_id.clone(),
            permission_mode: chat.permission_mode.unwrap_or(ExecutionMode::Default),
            plan_mode: chat.plan_mode.unwrap_or(false),
            model: chat.model.clone(),
            effort: effort.flatten(),
            fast: fast.flatten(),
            ultracode: ultracode.flatten(),
            adaptive_thinking: adaptive_thinking.flatten(),
        }
    }

    /// These settings on `adapter_id`: another provider knows neither the model nor the tuning.
    #[must_use]
    pub fn on(self, adapter_id: &str) -> Self {
        if self.adapter_id == adapter_id {
            return self;
        }
        Self {
            permission_mode: self.permission_mode,
            plan_mode: self.plan_mode,
            ..Self::asking(adapter_id)
        }
    }

    pub fn tuning(&self) -> SessionTuning {
        SessionTuning {
            effort: Some(self.effort),
            fast: Some(self.fast),
            ultracode: Some(self.ultracode),
            adaptive_thinking: Some(self.adaptive_thinking),
        }
    }
}
