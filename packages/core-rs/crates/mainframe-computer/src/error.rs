use crate::protocol::MAX_ACTIONS;

/// Why a call did nothing, in words the agent may read.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ComputerError {
    #[error("Computer Use is switched off in Mainframe's settings.")]
    Off,
    #[error("Mainframe's Computer Use helper isn't running on this Mac.")]
    HelperMissing,
    #[error(
        "Computer Use isn't confirmed yet. Ask the person to answer the panel on this Mac's screen."
    )]
    Unconfirmed,
    #[error("Mainframe and its Computer Use helper have different versions. Restart Mainframe.")]
    HelperIncompatible,
    #[error("The person said no. Don't ask again unless they tell you to.")]
    Denied,
    #[error("Nobody answered the approval in time.")]
    Expired,
    #[error("The approval ended without an answer. The person didn't say no.")]
    NotAnswered,
    #[error("The person pressed Stop. You can ask for an app again after their next message.")]
    StoppedByPerson,
    #[error("No such app on this Mac.")]
    NotFound,
    #[error(
        "The app didn't start, quit again, or was replaced on disk while it ran. If it is open, it has \
         to be restarted before you ask again. Ask the person to do that unless you started it."
    )]
    NotRunning,
    #[error(
        "Computer Use never works with this app. That goes for Mainframe and other coding agents, \
         terminals, code editors, automation, launcher and remote desktop apps, password managers, \
         System Settings and macOS's own dialogs."
    )]
    Blocked,
    #[error("Somebody said no a moment ago. Wait, and ask again only if the person tells you to.")]
    CoolingDown,
    #[error("Another chat is using Computer Use. Only one chat can use it at a time.")]
    OtherChat,
    #[error("This chat has no approved app. Ask for one with computer_request_app.")]
    NoGrant,
    #[error("The approval is See only, so nothing can be pressed or typed.")]
    SeeOnly,
    #[error("Another computer call of this chat is still running.")]
    Busy,
    #[error("The person is using the app. Wait a few seconds, then look again.")]
    PersonTookOver,
    #[error(
        "That isn't the latest view, so nothing was done. Look with computer_observe and use its observationId."
    )]
    StaleObservation,
    #[error(
        "The latest view has no element with that ID, so nothing was done. That view still counts: \
         use the IDs it lists."
    )]
    UnknownElement,
    #[error("Shortcuts for copy, paste, files and quitting aren't allowed, so nothing was done.")]
    ShortcutNotAllowed,
    #[error("Send 1 to {MAX_ACTIONS} actions of the documented shapes.")]
    InvalidActions,
    #[error("Cancelled.")]
    Cancelled,
    #[error("The Computer Use helper didn't answer. Try again.")]
    NoList,
    #[error("The app is hidden or minimised. Ask the person to show its window, then look again.")]
    AppHidden,
    #[error("The app's window couldn't be read. Check computer_status, then try again.")]
    NotObserved,
}
