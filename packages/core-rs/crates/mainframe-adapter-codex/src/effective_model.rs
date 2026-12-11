use std::{path::Path, time::Duration};

use mainframe_adapter_api::AdapterError;
use mainframe_types::model_choice::CliDefaults;
use serde_json::{Value, json};

use crate::jsonrpc::{JsonRpcClient, JsonRpcError};
use crate::session::spawn_temp_app_server;
use crate::turn_model::non_empty;

const PROBE_TIMEOUT: Duration = Duration::from_secs(10);

/// The configuration Codex itself would run `cwd` with: user config, profile,
/// `CODEX_HOME` and a trusted project's `.codex/config.toml` merged.
async fn read_config(client: &JsonRpcClient, cwd: &str) -> Result<Value, JsonRpcError> {
    let params = json!({"cwd": cwd, "includeLayers": false});
    let mut result = client.request("config/read", Some(params)).await?;
    Ok(result["config"].take())
}

async fn resolve(client: &JsonRpcClient, cwd: &str) -> Result<Option<String>, JsonRpcError> {
    let config = read_config(client, cwd).await?;
    if let Some(model) = non_empty(config["model"].as_str()) {
        return Ok(Some(model.to_owned()));
    }
    let started = client
        .request(
            "thread/start",
            Some(json!({
                "cwd": cwd,
                "ephemeral": true,
                "experimentalRawEvents": false,
                "persistExtendedHistory": false
            })),
        )
        .await?;
    Ok(non_empty(started["model"].as_str()).map(str::to_owned))
}

pub(crate) async fn probe(executable: &str, path: &str, cwd: &str) -> Option<String> {
    let client = match spawn_temp_app_server(executable, Some(Path::new(cwd)), true, path).await {
        Ok(client) => client,
        Err(error) => {
            tracing::warn!(%error, "could not start Codex model probe");
            return None;
        }
    };
    let result = tokio::time::timeout(PROBE_TIMEOUT, resolve(&client, cwd)).await;
    client.close();
    match result {
        Ok(Ok(model)) => model,
        Ok(Err(error)) => {
            tracing::warn!(%error, "could not resolve Codex configured model");
            None
        }
        Err(error) => {
            tracing::warn!(%error, "Codex configured model probe timed out");
            None
        }
    }
}

/// The model and reasoning effort Codex is configured for in `cwd`.
pub(crate) async fn configured_defaults(
    executable: &str,
    path: &str,
    cwd: &str,
) -> Result<CliDefaults, AdapterError> {
    let read = async {
        let client = spawn_temp_app_server(executable, Some(Path::new(cwd)), true, path).await?;
        let config = read_config(&client, cwd).await;
        client.close();
        Ok::<_, AdapterError>(config?)
    };
    let config = tokio::time::timeout(PROBE_TIMEOUT, read)
        .await
        .map_err(|_| AdapterError::Timeout("Codex configuration read timed out"))??;
    Ok(CliDefaults {
        model: non_empty(config["model"].as_str()).map(str::to_owned),
        effort: serde_json::from_value(config["model_reasoning_effort"].clone())?,
    })
}
