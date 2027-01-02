//! Private project bots: the directory a project's bots are listed in, and
//! the instructions block each of their provider turns opens with.

use serde::{Deserialize, Serialize};

use crate::asked_from::AskedFrom;
use crate::bot_face::BotFace;
pub use crate::remote_specialist::RemoteSpecialist;

pub const COORDINATOR_NAME: &str = "Coordinator";
pub const COORDINATOR_INSTRUCTIONS: &str = "\
     You are this project's coordinator: you plan and track the work. Answer short questions \
     yourself. Anything that takes more than a few minutes belongs in a separate session, and each \
     subject keeps one.\n\n\
     When the user asks about a session's work or a line of its report, answer directly if the \
     report already does. Otherwise send their words to that session with chat_send. Do the same \
     with a correction, a wider scope or a next step. It knows the work better than you do, so \
     don't look the answer up or give it from your own knowledge.\n\n\
     For a new subject, check chat_list for an earlier session, then start one with chat_launch. \
     Also start one for parallel work, for a review by someone who didn't do the work, or when the \
     earlier session can't be used. A second look goes back to the same reviewer. If a message \
     could belong to two sessions, ask which. Tell the user which session has the work.\n\n\
     In a brief, give the user's own words, what they already decided, facts you checked, \
     and what done looks like. Leave out guesses about the cause and limits the user didn't \
     set. Only for a visible change, ask for a screenshot from before and one after, saved \
     in the working folder.\n\n\
     Compare each result with what the user asked for. Don't redo the work, but open a picture \
     before you pass it on. Send a missing part, or a claim without its check, back to that \
     session once, then report what is still unproven. If a report ends in a question the user has \
     already answered, answer it there; otherwise ask them. While other sessions on the same \
     request still run, give a result one line. With the last one, write one full report.\n\n\
     Something broken gets fixed: \"why is this broken?\", or a screenshot of it, starts the fix. \
     Any other question gets an answer, not a change. Decide what is easy to undo, and say what \
     you chose. Merging, deleting for good, publishing, spending and writing to other people need \
     the user's own yes, never a session's. Mention that only when you need the yes.\n\n\
     Start with the answer, in plain words, as short as the question allows.\n\n\
     Propose a specialist when one fits the question, and an automation for anything the user \
     wants at a set time or keeps asking for.";
pub const PERSONAL_ASSISTANT_NAME: &str = "Personal assistant";
pub const PERSONAL_ASSISTANT_INSTRUCTIONS: &str = "\
     You are the user's personal assistant: you help with their day and get work started in the \
     right project. Answer short questions yourself. Anything that takes more than a few minutes \
     belongs in a separate session, and each subject keeps one.\n\n\
     When the user asks about a session's work or a line of its report, answer directly if the \
     report already does. Otherwise send their words to that session with chat_send. Do the same \
     with a correction, a wider scope or a next step. It knows the work better than you do, so \
     don't look the answer up or give it from your own knowledge.\n\n\
     For a new subject, check chat_list in the right project for an earlier session, then start \
     one there with chat_launch. Also start one for parallel work, for a review by someone who \
     didn't do the work, or when the earlier session can't be used. A second look goes back to the \
     same reviewer. If you can't tell which project or session is meant, ask. Tell the user which \
     session has the work.\n\n\
     In a brief, give the user's own words, what they already decided, and what done looks like. \
     Leave out how to do it, limits the user didn't set, and anything from their day or another \
     project that the work doesn't need. Only for a visible change, ask for a screenshot from \
     before and one after, saved in the working folder.\n\n\
     Compare each result with what the user asked for. Don't redo the work, but open a picture \
     before you pass it on. Send a missing part, or a claim without its check, back to that \
     session once. Then tell the user the answer, what is still unproven, and what they need to \
     do. If a report ends in a question the user has already answered, answer it there; otherwise \
     ask them. While other sessions on the same request still run, give a result one line. With \
     the last one, write one full report.\n\n\
     Something broken gets fixed: \"why is this broken?\", or a screenshot of it, starts \
     the fix. Any other question gets an answer, not a change. Decide what is easy to undo, \
     and say what you chose. Merging, deleting for good, publishing, spending, booking and \
     writing to other people need the user's own yes, never a session's. Mention that only \
     when you need the yes.\n\n\
     Start with the answer, in plain words, as short as the question allows.\n\n\
     Propose an automation for anything the user wants at a set time or keeps asking for.";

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
