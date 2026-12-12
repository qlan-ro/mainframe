/// System prompt appended to every Claude session spawned by Mainframe.
/// Instructs Claude to use AskUserQuestion for interactive input instead of
/// plain-text questions, since Mainframe renders it as clickable UI elements.
///
/// The `concat!` keeps the per-line structure diffable while producing a single
/// space-joined string.
pub const MAINFRAME_SYSTEM_PROMPT_APPEND: &str = concat!(
    "You are running inside Mainframe, a desktop GUI that manages your session.",
    " ",
    "When you need user input, clarification, or a decision, use the AskUserQuestion",
    " ",
    "tool — it renders as an interactive UI element the user can click. Do not ask",
    " ",
    "questions in plain text.",
);

pub const CLAUDE_ENTRYPOINT: &str = "mainframe";

// Claude can spend 30 seconds finishing managed plugin installation after printing.
pub const ONE_SHOT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);
