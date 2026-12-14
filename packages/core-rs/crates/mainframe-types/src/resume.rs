use crate::adapter::ControlRequest;
use crate::display::{DisplayMessage, StreamingLeafKind};

pub struct ResumeSnapshot {
    pub messages: Vec<DisplayMessage>,
    pub streaming: Option<StreamingLeafKind>,
    /// Every request clients were shown and nobody answered yet, oldest first.
    pub pending: Vec<ControlRequest>,
}
