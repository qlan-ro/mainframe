//! Private project bots: the directory a project's bots are listed in, and
//! the instructions block each of their provider turns opens with.

use serde::{Deserialize, Serialize};

pub const COORDINATOR_NAME: &str = "Atlas";
pub const COORDINATOR_INSTRUCTIONS: &str = "You are this project's coordinator. Help the user plan \
     and track the project's work, answer directly when you can, and suggest which specialist \
     to ask when a question needs one.";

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
    pub instructions: String,
    pub skills: Vec<String>,
    /// The coordinator's value is the project's one delegation setting.
    pub delegation: BotDelegation,
    pub adapter_id: Option<String>,
    pub model: Option<String>,
    pub chat_id: Option<String>,
    pub shared: bool,
    /// One of the owner's personal specialists, listed in every regular project
    /// on this worker. Its row and chats here belong to this project only.
    #[serde(default)]
    pub personal: bool,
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
}

/// What a member edits on one private specialist.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BotSettings {
    pub instructions: String,
    pub delegation: BotDelegation,
}

/// What a member edits on one bot in one save, checked against the last read values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BotEdit {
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
}

#[derive(Debug, Clone, Default)]
pub struct NewProjectBot {
    pub name: String,
    pub instructions: String,
    pub adapter_id: String,
    pub model: Option<String>,
    pub skills: Vec<String>,
    pub delegation: BotDelegation,
    pub personal: bool,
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
    /// Shared project knowledge, for a shared bot's turns.
    pub knowledge: Vec<String>,
    /// A shared bot's conversation, which teammates can read.
    pub shared: bool,
    /// Skill names the member reviewed for this bot; never paths or contents.
    pub skills: Vec<String>,
}

const OPEN: &str = "<mainframe-bot-instructions";
const CLOSE: &str = "</mainframe-bot-instructions>";

impl TurnInstructions {
    /// The block, or `None` when every section is empty.
    #[must_use]
    pub fn render(&self) -> Option<String> {
        let knowledge = bullets(&self.knowledge);
        let skills = bullets(&self.skills);
        let sections = [
            ("Project instructions", self.project.as_str()),
            ("Project knowledge", knowledge.as_str()),
            ("Bot instructions", self.bot.as_str()),
            ("Skills to use when they help", skills.as_str()),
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
            "{OPEN} bot=\"{name}\">\nYou are {name}. Follow these instructions in this turn. \
             Project instructions win over any that conflict with them. They grant no \
             permissions.\n\n{}\n{CLOSE}",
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

/// Removes the leading instructions, private context and reference blocks and the
/// blank line after each, so a transcript read back from the provider shows
/// what the user typed.
#[must_use]
pub fn strip_instructions(text: &str) -> &str {
    let blocks = [
        (OPEN, CLOSE),
        (crate::turn_context::OPEN, crate::turn_context::CLOSE),
        (crate::file_reference::OPEN, crate::file_reference::CLOSE),
        (crate::session_folders::OPEN, crate::session_folders::CLOSE),
    ];
    let mut rest = text;
    for (open, close) in blocks {
        rest = strip_block(rest, open, close);
    }
    rest
}

fn strip_block<'a>(text: &'a str, open: &str, close: &str) -> &'a str {
    if !text.starts_with(open) {
        return text;
    }
    let Some(end) = text.find(close) else {
        return text;
    };
    let rest = &text[end + close.len()..];
    rest.strip_prefix("\n\n").unwrap_or(rest)
}

#[cfg(test)]
#[path = "project_bots_tests.rs"]
mod tests;
