use super::{AdapterError, BoxFuture, ChatMessage};

/// Plan and skill paths a full history read collected on the way, with the
/// parent-transcript stamps they were read at. Kept in the history snapshot so
/// a cache hit does not re-read the transcript to find them again.
#[derive(Default, Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct CollectedHistoryFiles {
    pub plans: Vec<String>,
    pub skill_names: Vec<String>,
    pub sources: Option<Vec<crate::HistoryDependency>>,
}

/// The newest part of an adapter's paginated history, oldest first. `older` is
/// whether turns before it remain.
#[derive(Debug, Clone, PartialEq)]
pub struct HistoryPage {
    pub messages: Vec<ChatMessage>,
    pub older: bool,
}

/// What a window read is asked for: the page size, and when to stop paging.
#[derive(Clone, Copy)]
pub struct WindowRequest<'a> {
    pub turns: usize,
    pub enough: &'a (dyn Fn(&[ChatMessage]) -> bool + Send + Sync),
}

/// What `AdapterSession::load_history_window` resolves to.
pub type HistoryPageFuture<'a> = BoxFuture<'a, Result<Option<HistoryPage>, AdapterError>>;

#[derive(Default, Debug)]
pub struct HistoryFiles {
    pub plans: Vec<String>,
    pub skills: Vec<mainframe_types::context::SkillFileEntry>,
}
