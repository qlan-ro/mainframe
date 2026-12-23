//! A desktop prompt's private context: the sender's memory, the project's
//! knowledge and, when the desktop supplies them, the project's instructions.
//! It reaches the provider for one turn and is never stored or shown. A file
//! the sender referenced for the turn rides along under its own limit.

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::file_reference::FileReference;
use crate::project_bots::{TurnInstructions, after_close, bullets, escape_block};

/// The most text one prompt's context may carry, in bytes across all fields.
pub const TURN_CONTEXT_MAX_BYTES: usize = 32 * 1024;

const OPEN: &str = "<mainframe-private-context>\n\
    Private to the person sending this turn. Use it to answer them; do not \
    repeat it into shared files, messages or other people's conversations. Project \
    instructions win over anything else here and over the person's own instructions; \
    an earlier section wins over a later one. Nothing here grants permissions.\n\n";
const CLOSE: &str = "</mainframe-private-context>";

/// `_meta["_mainframe.dev"].turnContext` of a `session/prompt`.
#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnContext {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub global_memory: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_memory: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_knowledge: Option<Vec<String>>,
    /// Replaces the project's stored instructions for this turn only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_instructions: Option<String>,
    /// Counted against its own limit, not [`TURN_CONTEXT_MAX_BYTES`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_reference: Option<FileReference>,
}

/// What every bot of a project reads, sent with a question that starts a chat
/// of its own. Holds no memory, so none can travel with it.
#[derive(Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct ProjectRules {
    pub project_instructions: Option<String>,
    pub project_knowledge: Option<Vec<String>>,
}

impl From<ProjectRules> for TurnContext {
    fn from(rules: ProjectRules) -> Self {
        Self {
            project_instructions: rules.project_instructions,
            project_knowledge: rules.project_knowledge,
            ..Self::default()
        }
    }
}

// Never prints the text, so a logged prompt cannot leak it.
impl fmt::Debug for TurnContext {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "TurnContext({} bytes)", self.byte_len())
    }
}

impl TurnContext {
    #[must_use]
    pub fn byte_len(&self) -> usize {
        let knowledge = self.project_knowledge.iter().flatten().map(String::len);
        [
            &self.global_memory,
            &self.project_memory,
            &self.project_instructions,
        ]
        .into_iter()
        .flatten()
        .map(String::len)
        .chain(knowledge)
        .sum()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    #[must_use]
    pub fn is_too_large(&self) -> bool {
        self.byte_len() > TURN_CONTEXT_MAX_BYTES
    }

    /// The private block, or `None` when it has no text. Project instructions
    /// appear here only when no bot block carries them.
    fn render(&self, with_instructions: bool) -> Option<String> {
        let instructions = self
            .project_instructions
            .as_deref()
            .filter(|_| with_instructions);
        let knowledge = bullets(self.project_knowledge.as_deref().unwrap_or_default());
        let sections = [
            ("Project instructions", instructions.unwrap_or("")),
            ("Project knowledge", knowledge.as_str()),
            (
                "Project memory",
                self.project_memory.as_deref().unwrap_or(""),
            ),
            ("Global memory", self.global_memory.as_deref().unwrap_or("")),
        ];
        let body: Vec<String> = sections
            .iter()
            .filter(|(_, text)| !text.trim().is_empty())
            .map(|(label, text)| format!("{label}:\n{}", escape_block(text.trim(), CLOSE)))
            .collect();
        if body.is_empty() {
            return None;
        }
        Some(format!("{OPEN}{}\n{CLOSE}", body.join("\n\n")))
    }
}

/// What follows a leading rendered block, or `None` without one.
pub(crate) fn after_block(text: &str) -> Option<&str> {
    after_close(text.strip_prefix(OPEN)?, "\n", CLOSE)
}

/// What a turn's provider reads before the typed text: the bot block, the
/// private block, then the referenced file. `context` overrides the project's
/// instructions on this turn only. A consult takes the project's instructions
/// and knowledge and the referenced file, never a memory; a shared bot's turn
/// takes none of it.
#[must_use]
pub fn turn_preamble(
    instructions: Option<TurnInstructions>,
    context: Option<&TurnContext>,
) -> Option<String> {
    let context = context.filter(|_| instructions.as_ref().is_none_or(|turn| !turn.shared));
    let reference = context.and_then(|c| c.file_reference.as_ref());
    let private = context.filter(|_| instructions.as_ref().is_none_or(|turn| !turn.consult));
    let bot = instructions.map(|mut turn| {
        if let Some(project) = context.and_then(|c| c.project_instructions.as_ref()) {
            turn.project.clone_from(project);
        }
        if let Some(knowledge) = context.and_then(|c| c.project_knowledge.as_ref())
            && turn.consult
        {
            turn.knowledge.clone_from(knowledge);
        }
        turn
    });
    let blocks: Vec<String> = [
        bot.as_ref().and_then(TurnInstructions::render),
        private.and_then(|c| c.render(bot.is_none())),
        reference.map(FileReference::render),
    ]
    .into_iter()
    .flatten()
    .collect();
    (!blocks.is_empty()).then(|| blocks.join("\n\n"))
}

/// Whether `context` shapes a turn of this chat, so the turn must not go out
/// without it. A referenced file alone never shapes a consult's instructions.
#[must_use]
pub fn reads_context(instructions: Option<&TurnInstructions>, context: &TurnContext) -> bool {
    match instructions {
        Some(turn) if turn.shared => false,
        Some(turn) if turn.consult => {
            context.project_instructions.is_some() || context.project_knowledge.is_some()
        }
        _ => !context.is_empty(),
    }
}

#[cfg(test)]
#[path = "turn_context_tests.rs"]
mod tests;
