/// Why a chat takes no more input.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadOnly {
    Moved,
    /// Its final copy is on its way to another member. Ends when they have it or the offer ends.
    HandingOver,
    /// The removed bot's name.
    Removed(String),
}

impl ReadOnly {
    /// Why the chat refuses input, for the person who gave it.
    pub(crate) fn refusal(&self) -> String {
        match self {
            Self::Moved => "This session moved to another worker. Continue it there.".to_owned(),
            Self::HandingOver => "This session is on its way to a teammate, who has its latest state. Take it back to continue here.".to_owned(),
            Self::Removed(bot) => format!("{bot} was removed. You can still read this chat."),
        }
    }
}
