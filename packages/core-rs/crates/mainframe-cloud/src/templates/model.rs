use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BotTemplate {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub instructions: String,
    pub skills: Vec<String>,
    pub adapter_id: Option<String>,
    pub model: Option<String>,
    pub delegation: String,
    pub revision: i64,
    pub author_id: String,
    pub updated_by: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublishTemplate {
    pub name: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub skills: Vec<String>,
    #[serde(default)]
    pub adapter_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default = "default_delegation")]
    pub delegation: String,
    pub request_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReplaceTemplate {
    pub revision: i64,
    pub name: String,
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub skills: Vec<String>,
    #[serde(default)]
    pub adapter_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default = "default_delegation")]
    pub delegation: String,
}

fn default_delegation() -> String {
    "ask".to_owned()
}
