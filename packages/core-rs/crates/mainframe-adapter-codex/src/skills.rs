use std::path::Path;

use mainframe_adapter_api::AdapterError;
use mainframe_types::skill::{Skill, SkillInvocation, SkillScope};
use serde::Deserialize;
use serde_json::json;

use crate::session::spawn_temp_app_server;

#[derive(Deserialize)]
struct SkillsResponse {
    data: Vec<SkillsEntry>,
}

#[derive(Deserialize)]
struct SkillsEntry {
    skills: Vec<SkillMetadata>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SkillMetadata {
    name: String,
    description: String,
    path: String,
    scope: String,
    enabled: bool,
    plugin_id: Option<String>,
    interface: Option<SkillInterface>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SkillInterface {
    display_name: Option<String>,
}

pub async fn list_skills(
    executable: &str,
    project_path: &str,
    resolved_path: &str,
) -> Result<Vec<Skill>, AdapterError> {
    let client = spawn_temp_app_server(
        executable,
        Some(Path::new(project_path)),
        false,
        resolved_path,
        None,
    )
    .await?;
    let response = client
        .request(
            "skills/list",
            Some(json!({ "cwds": [project_path], "forceReload": true })),
        )
        .await;
    client.close();
    Ok(enabled_skills(response.map_err(AdapterError::from)?)?
        .map(|skill| {
            let scope = if skill.plugin_id.is_some() {
                SkillScope::Plugin
            } else if skill.scope == "repo" {
                SkillScope::Project
            } else {
                SkillScope::Global
            };
            Skill {
                id: format!("codex:{}", skill.path),
                adapter_id: "codex".into(),
                display_name: skill
                    .interface
                    .and_then(|interface| interface.display_name)
                    .unwrap_or_else(|| skill.name.clone()),
                invocation_name: Some(skill.name.clone()),
                argument_hint: None,
                name: skill.name,
                description: skill.description,
                scope,
                plugin_name: skill.plugin_id,
                file_path: skill.path,
                content: String::new(),
            }
        })
        .collect())
}

/// The enabled skills a `skills/list` reply lists.
fn enabled_skills(
    response: serde_json::Value,
) -> Result<impl Iterator<Item = SkillMetadata>, AdapterError> {
    let response: SkillsResponse = serde_json::from_value(response).map_err(AdapterError::from)?;
    Ok(response
        .data
        .into_iter()
        .flat_map(|entry| entry.skills)
        .filter(|skill| skill.enabled))
}

/// Refuses a skill the session's app-server no longer has enabled at `cwd`:
/// it would ignore the selection and the agent would get only the text.
pub(crate) async fn require_enabled(
    client: &crate::jsonrpc::JsonRpcClient,
    cwd: &str,
    skill: &SkillInvocation,
) -> Result<(), AdapterError> {
    let params = json!({ "cwds": [cwd], "forceReload": false });
    let response = client.request("skills/list", Some(params)).await;
    let enabled = enabled_skills(response.map_err(AdapterError::from)?)?
        .any(|listed| listed.path == skill.path && listed.name == skill.name);
    if enabled {
        return Ok(());
    }
    Err(AdapterError::DeliveryRejected(format!(
        "The Codex skill \"{}\" is not enabled in this project any more, so nothing was sent.",
        skill.name
    )))
}
