//! Slash commands (pinned v2 schema `6cfd016aa671`): the `availableCommands`
//! list a `session/new` or `session/resume` reply carries, and the
//! `available_commands_update` that replaces it. Each list is the session's
//! complete list. `_meta["_mainframe.dev"]` says where a command comes from;
//! a plain client needs none of it to show or run one.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::extensions::MAINFRAME_META_NAMESPACE;
use crate::skill::SkillScope;

pub const AVAILABLE_COMMANDS_UPDATE: &str = "available_commands_update";

/// One `type: "command"` entry: invoked by a prompt whose first text block
/// is `/name`, then whitespace or the end of the block.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename = "command", rename_all = "camelCase")]
pub struct AvailableCommand {
    pub name: String,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<TextCommandInput>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// `type: "text"`: everything after the name and the whitespace after it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename = "text")]
pub struct TextCommandInput {
    pub hint: String,
}

/// What runs a command, as `_meta["_mainframe.dev"]` on its entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandSource {
    /// The daemon expands it before the agent sees the prompt.
    Mainframe,
    /// The agent's runtime advertised it.
    Provider,
    /// A skill the agent's runtime loads from the session's directory or the
    /// user's configuration.
    Skill,
}

/// `_meta["_mainframe.dev"]` on an [`AvailableCommand`]: its source, and for
/// a skill the label and scope the app's pickers show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOrigin {
    pub source: CommandSource,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adapter_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    /// What to type after the name, only when the provider or the skill's file
    /// says so; the entry's `input` may carry a stand-in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub argument_hint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<SkillScope>,
}

impl CommandOrigin {
    /// The entry's `_meta`, under the Mainframe namespace.
    pub fn to_meta(&self) -> Option<Value> {
        let origin = serde_json::to_value(self).ok()?;
        Some(json!({ MAINFRAME_META_NAMESPACE: origin }))
    }
}

/// `session/update` params replacing `session_id`'s command list.
pub fn available_commands_update_params(session_id: &str, commands: &[AvailableCommand]) -> Value {
    json!({
        "sessionId": session_id,
        "update": { "sessionUpdate": AVAILABLE_COMMANDS_UPDATE, "availableCommands": commands },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_carries_its_type_tags_and_omits_what_it_lacks() {
        let origin = CommandOrigin {
            source: CommandSource::Skill,
            adapter_id: Some("claude".into()),
            display_name: Some("Review".into()),
            argument_hint: None,
            scope: Some(SkillScope::Project),
        };
        let command = AvailableCommand {
            name: "review".into(),
            description: "Review a change".into(),
            input: Some(TextCommandInput {
                hint: "what to review".into(),
            }),
            meta: origin.to_meta(),
        };
        let wire = serde_json::to_value(&command).unwrap();
        assert_eq!(
            wire,
            json!({
                "type": "command", "name": "review", "description": "Review a change",
                "input": { "type": "text", "hint": "what to review" },
                "_meta": { "_mainframe.dev": {
                    "source": "skill", "adapterId": "claude", "displayName": "Review", "scope": "project"
                } }
            })
        );
        assert_eq!(
            serde_json::from_value::<AvailableCommand>(wire).unwrap(),
            command
        );
        let bare = AvailableCommand {
            name: "x".into(),
            description: String::new(),
            input: None,
            meta: None,
        };
        assert_eq!(
            serde_json::to_value(bare).unwrap(),
            json!({ "type": "command", "name": "x", "description": "" })
        );
        let params = available_commands_update_params("s1", &[]);
        assert_eq!(
            params,
            json!({ "sessionId": "s1", "update": {
                "sessionUpdate": "available_commands_update", "availableCommands": []
            } })
        );
    }
}
