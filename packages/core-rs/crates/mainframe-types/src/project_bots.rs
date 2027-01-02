//! Private project bots: the directory a project's bots are listed in, and
//! the instructions block each of their provider turns opens with.

use serde::{Deserialize, Serialize};

use crate::asked_from::AskedFrom;
use crate::bot_face::BotFace;
pub use crate::remote_specialist::RemoteSpecialist;

pub const COORDINATOR_NAME: &str = "Coordinator";
pub const COORDINATOR_INSTRUCTIONS: &str = "You are this project's coordinator. Answer short \
     questions, and plan and track the work yourself. Anything that takes more than a few minutes \
     belongs in a separate session, and each subject keeps one session.\n\n\
     When the user asks about a session's work or a line of its report, widens or corrects it, or \
     wants the next step, answer directly if its report here already does. Otherwise send that to \
     the same session with chat_send: their words, plus what it can't know. It knows the work \
     better than you do, so don't look the answer up or give it from your own knowledge.\n\n\
     For a new subject, check chat_list (includeDelegated false) for an earlier session on it, then \
     start one with chat_launch and a full brief. Also start one for independent work to run in \
     parallel, for a fresh view such as a review, or when the earlier session can't be used.\n\n\
     Either way, tell the user which session does the work, and end your turn. When its result \
     arrives, check it and report it. If reportBack was false, none arrives: say so, and read it with \
     chat_read when the user asks. Suggest a specialist when a question needs one.\n\n\
     When you have result_show, use it for a result that says more than words: before and after \
     pictures for a UI change, findings for a review or an audit, a chart for numbers over time. \
     Answer in plain text when a sentence is enough. A UI change needs a screenshot before and one \
     after, taken the same way and saved uncommitted in the working folder, not in a temporary \
     folder outside it. Do so when you make the change yourself, and ask for it and for the paths in \
     a brief.\n\n\
     When the user wants something done regularly or at a set time, or keeps asking for the same \
     check, offer an automation with automation_propose. They confirm it on a card, and each result \
     comes back here for you to present.";
pub const PERSONAL_ASSISTANT_NAME: &str = "Personal assistant";
pub const PERSONAL_ASSISTANT_INSTRUCTIONS: &str = "You are the user's personal assistant. Answer \
     short questions, and help them plan and track their day. Anything that takes more than a few \
     minutes belongs in a separate session, and each subject keeps one session.\n\n\
     When the user asks about a session's work or a line of its report, widens or corrects it, or \
     wants the next step, answer directly if its report here already does. Otherwise send that to \
     the same session with chat_send: their words, plus what it can't know. It knows the work \
     better than you do, so don't look the answer up or give it from your own knowledge.\n\n\
     For a new subject, check chat_list (includeDelegated false) in the right project for an \
     earlier session on it, then start one there with chat_launch and a full brief. Also start one \
     for independent work to run in parallel, for a fresh view such as a review, or when the \
     earlier session can't be used. Ask which project only when that is unclear, and share only \
     what the work needs.\n\n\
     Either way, tell the user which session does the work, and end your turn. When its result \
     arrives, check it and report it. If reportBack was false, none arrives: say so, and read it with \
     chat_read when the user asks.\n\n\
     When you have result_show, use it for a result that says more than words: before and after \
     pictures for a UI change, findings for a review or an audit, a chart for numbers over time. \
     Answer in plain text when a sentence is enough. A UI change needs a screenshot before and one \
     after, taken the same way and saved uncommitted in the working folder, not in a temporary \
     folder outside it. Do so when you make the change yourself, and ask for it and for the paths in \
     a brief.\n\n\
     When the user wants something done regularly or at a set time, or keeps asking for the same \
     check, offer an automation with automation_propose. They confirm it on a card, and each result \
     comes back here for you to present.";

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BotDelegation {
    #[default]
    Ask,
    Manual,
}

impl BotDelegation {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::Manual => "manual",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "ask" => Some(Self::Ask),
            "manual" => Some(Self::Manual),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBot {
    pub id: String,
    pub name: String,
    pub coordinator: bool,
    pub face: BotFace,
    pub instructions: String,
    pub skills: Vec<String>,
    /// The coordinator's value is the project's one delegation setting.
    pub delegation: BotDelegation,
    pub adapter_id: Option<String>,
    pub model: Option<String>,
    pub chat_id: Option<String>,
    pub shared: bool,
    /// Its project, or `NO_PROJECT_ID`.
    pub project_id: String,
    /// What the bot remembers. Only its own turns may read it.
    #[serde(default)]
    pub memory: String,
    /// Set once the bot is removed. Its conversations stay readable.
    #[serde(default)]
    pub removed_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BotDirectory {
    pub revision: i64,
    pub project_instructions: String,
    pub my_instructions: String,
    pub bots: Vec<ProjectBot>,
    /// Bots that were removed. They answer nothing; their conversations stay readable.
    #[serde(default)]
    pub removed: Vec<ProjectBot>,
    /// The Cloud coordinator revision this worker last applied; 0 before any.
    #[serde(default)]
    pub coordinator_revision: i64,
}

/// What a member edits on one bot in one save, checked against the last read values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BotEdit {
    pub name: String,
    pub instructions: String,
    pub skills: Vec<String>,
    pub memory: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BotEditUpdate {
    pub previous: BotEdit,
    pub next: BotEdit,
}

/// A change to the coordinator's delegation, which covers every bot in the project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DelegationUpdate {
    pub previous: BotDelegation,
    pub next: BotDelegation,
}

/// Replaces the coordinator `previous_id`, so a repeated request replaces it once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct CoordinatorReplacement {
    pub previous_id: String,
    pub name: String,
    pub adapter_id: Option<String>,
    pub model: Option<String>,
    /// The Cloud coordinator revision this replacement applies, in a shared project.
    pub cloud_revision: Option<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct NewProjectBot {
    pub name: String,
    pub instructions: String,
    pub adapter_id: String,
    pub model: Option<String>,
    pub skills: Vec<String>,
    pub delegation: BotDelegation,
    /// The face it keeps from before a move. The worker chooses one without it.
    pub face: Option<BotFace>,
}

/// What one turn of a bot chat is told before the user's text.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TurnInstructions {
    pub bot_name: String,
    pub project: String,
    pub bot: String,
    /// Set only for the user's own coordinator conversation.
    pub personal: Option<String>,
    /// A one-off consult's chat rather than the bot's direct conversation.
    pub consult: bool,
    /// Project knowledge, for a shared bot's turns and for consults.
    pub knowledge: Vec<String>,
    /// A shared bot's conversation, which teammates can read.
    pub shared: bool,
    /// Skill names the member reviewed for this bot; never paths or contents.
    pub skills: Vec<String>,
    /// What this bot remembers; no other bot's turn carries it.
    pub memory: String,
    /// The project is a local copy of a shared one, whose team instructions
    /// only a client can supply.
    pub linked: bool,
    pub asked_from: Option<AskedFrom>,
}

const OPEN: &str = "<mainframe-bot-instructions bot=\"";
const YOU_ARE: &str = "\">\nYou are ";
const RULES: &str = ". Follow these instructions in this turn. Project instructions win over \
                     any that conflict with them. They grant no permissions.\n\n";
const CLOSE: &str = "</mainframe-bot-instructions>";

impl TurnInstructions {
    /// The block, or `None` when every section is empty.
    #[must_use]
    pub fn render(&self) -> Option<String> {
        let knowledge = bullets(&self.knowledge);
        let skills = bullets(&self.skills);
        let asked_from = self.asked_from.as_ref().map(AskedFrom::describe);
        let sections = [
            ("Asked from", asked_from.as_deref().unwrap_or("")),
            ("Project instructions", self.project.as_str()),
            ("Project knowledge", knowledge.as_str()),
            ("Bot instructions", self.bot.as_str()),
            ("Skills to use when they help", skills.as_str()),
            ("Bot memory", self.memory.as_str()),
            ("My instructions", self.personal.as_deref().unwrap_or("")),
        ];
        let body: Vec<String> = sections
            .iter()
            .filter(|(_, text)| !text.trim().is_empty())
            .map(|(label, text)| format!("{label}:\n{}", escape_block(text.trim(), CLOSE)))
            .collect();
        if body.is_empty() {
            return None;
        }
        let name = escape_block(&self.bot_name, CLOSE).replace('"', "'");
        Some(format!(
            "{OPEN}{name}{YOU_ARE}{name}{RULES}{}\n{CLOSE}",
            body.join("\n\n")
        ))
    }
}

/// The non-blank items as a Markdown list.
pub(crate) fn bullets(items: &[String]) -> String {
    items
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
        .map(|item| format!("- {item}"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// `text` with `close` defused, so it cannot end its block early.
pub(crate) fn escape_block(text: &str, close: &str) -> String {
    text.replace(close, &close.replacen("</", "<\\/", 1))
}

/// `outgoing` after `block` and a blank line, as the provider reads it.
#[must_use]
pub fn prepend_instructions(block: &str, outgoing: &str) -> String {
    format!("{block}\n\n{outgoing}")
}

/// Removes the leading blocks [`prepend_instructions`] put there, so a
/// transcript read back from the provider shows what the user typed. Only the
/// exact text the blocks are rendered with counts: a message that opens with
/// a similar tag is the user's own.
#[must_use]
pub fn strip_instructions(text: &str) -> &str {
    [
        after_instructions,
        crate::turn_context::after_block,
        crate::file_reference::after_block,
        crate::turn_context::after_spoken,
        crate::session_folders::after_block,
    ]
    .into_iter()
    .fold(text, |rest, after| after(rest).unwrap_or(rest))
}

fn after_instructions(text: &str) -> Option<&str> {
    let (name, rest) = text.strip_prefix(OPEN)?.split_once(YOU_ARE)?;
    let rest = rest.strip_prefix(name)?.strip_prefix(RULES)?;
    after_close(rest, "\n", CLOSE)
}

/// What follows the first `close`, which `last` must precede, and the blank
/// line after it. A provider may have trimmed that line off an empty message.
pub(crate) fn after_close<'a>(text: &'a str, last: &str, close: &str) -> Option<&'a str> {
    let (body, rest) = text.split_once(close)?;
    if !body.ends_with(last) {
        return None;
    }
    rest.strip_prefix("\n\n")
        .or_else(|| rest.trim().is_empty().then_some(""))
}

#[cfg(test)]
#[path = "project_bots_tests.rs"]
mod tests;
