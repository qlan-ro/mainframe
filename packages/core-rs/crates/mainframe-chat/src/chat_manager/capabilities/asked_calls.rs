use super::*;

/// The tool calls of a chat that wait for the person's permission, kept so a
/// restart asks again about those and about no other call left open.
pub trait AskedCalls: Send + Sync {
    fn asked_calls(&self, chat_id: &str) -> Result<Vec<String>, SeamError>;
    fn set_asked_calls(&self, chat_id: &str, calls: &[String]) -> Result<(), SeamError>;
}
