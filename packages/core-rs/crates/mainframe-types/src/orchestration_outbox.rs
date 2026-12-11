use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentOutboxEntry {
    pub entry_id: String,
    pub from_chat_id: String,
    pub preview: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub system_originated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivery: Option<OutboxDelivery>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutboxDelivery {
    Delivering,
    Stalled,
}

/// A task result a parent's queued input carries, settled when its provider takes it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QueuedTaskResult {
    pub task_id: String,
    pub child_chat_id: String,
}
