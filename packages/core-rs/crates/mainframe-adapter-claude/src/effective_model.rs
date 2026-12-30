use mainframe_adapter_api::AdapterError;
use serde_json::Value;

pub(crate) fn applied_model(response: &Value) -> Option<String> {
    if response.get("subtype")?.as_str()? != "success" {
        return None;
    }
    response
        .get("response")?
        .get("applied")?
        .get("model")?
        .as_str()
        .filter(|model| !model.is_empty())
        .map(str::to_string)
}

pub(crate) async fn required_probe(
    executable: &str,
    path: &str,
    cwd: &str,
) -> Result<String, AdapterError> {
    probe(executable, path, cwd).await.ok_or(AdapterError::Unavailable("Couldn’t read which model Claude Code is set to. Choose a model, or check Claude Code’s settings."))
}

pub(crate) async fn probe(executable: &str, path: &str, cwd: &str) -> Option<String> {
    let reply = crate::control_probe::probe(
        executable,
        path,
        Some(cwd),
        &[("effective-model", "get_settings")],
    )
    .await?;
    applied_model(&reply)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_applied_model_instead_of_catalog_recommendation() {
        assert_eq!(
            applied_model(&json!({"subtype":"success", "response": {
                "applied":{"model":"claude-fable-5-1"},
                "models":[{"value":"default","resolvedModel":"claude-opus-5"}]
            }}))
            .as_deref(),
            Some("claude-fable-5-1")
        );
        assert_eq!(
            applied_model(&json!({"subtype":"error", "error":"unsupported"})),
            None
        );
        assert_eq!(
            applied_model(&json!({"subtype":"success", "response":{}})),
            None
        );
    }
}
