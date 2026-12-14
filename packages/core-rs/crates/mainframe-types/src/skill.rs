use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SkillScope {
    Project,
    Global,
    Plugin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentScope {
    Project,
    Global,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub id: String,
    pub adapter_id: String,
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub scope: SkillScope,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin_name: Option<String>,
    pub file_path: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invocation_name: Option<String>,
}

/// A skill a prompt runs by name, for a runtime that loads it from a
/// structured selection (Codex `turn/start` input `{type: "skill"}`) rather
/// than from the prompt's text. `path` is the skill's `SKILL.md`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillInvocation {
    pub name: String,
    pub path: String,
}

impl SkillInvocation {
    /// Whether `text` opens with `/name`, then whitespace or its end.
    pub fn named_by(&self, text: &str) -> bool {
        text.strip_prefix('/')
            .and_then(|rest| rest.strip_prefix(self.name.as_str()))
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(char::is_whitespace))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentConfig {
    pub id: String,
    pub adapter_id: String,
    pub name: String,
    pub description: String,
    pub scope: AgentScope,
    pub file_path: String,
    pub content: String,
    /// The complete declared frontmatter `description`, when the file has one
    /// — `description` carries the one-line picker caption.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub full_description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSkillInput {
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub content: String,
    pub scope: AgentScope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAgentInput {
    pub name: String,
    pub description: String,
    pub content: String,
    pub scope: AgentScope,
}
