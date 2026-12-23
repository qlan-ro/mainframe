use crate::protocol::MAX_ACTIONS;

/// Why a call did nothing, in words the agent may read.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ComputerError {
    #[error("Computer Use is switched off in Mainframe's settings.")]
    Off,
    #[error("Mainframe's Computer Use helper isn't running on this Mac.")]
    HelperMissing,
    #[error("The person said no. Don't ask again unless they tell you to.")]
    Denied,
    #[error("Nobody answered the approval in time.")]
    Expired,
    #[error("Another chat is using Computer Use. Only one chat can use it at a time.")]
    OtherChat,
    #[error("This chat has no approved app. Ask for one with computer_request_app.")]
    NoGrant,
    #[error("The approval is See only, so nothing can be pressed or typed.")]
    SeeOnly,
    #[error("Another computer call of this chat is still running.")]
    Busy,
    #[error("Look first with computer_observe: actions refer to its latest answer.")]
    StaleObservation,
    #[error("The latest observation has no such element.")]
    UnknownElement,
    #[error("The point is outside the app's window.")]
    OutsideWindow,
    #[error("Send 1 to {MAX_ACTIONS} actions of the documented shapes.")]
    InvalidActions,
    #[error("Cancelled.")]
    Cancelled,
    #[error("The app's window couldn't be read. Check computer_status, then try again.")]
    NotObserved,
}
