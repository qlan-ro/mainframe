use std::{path::Path, time::Duration};

use mainframe_adapter_api::AdapterError;
use mainframe_adapter_api::provider_effort::{ProviderEffort, known_efforts};
use mainframe_types::model_choice::CliDefaults;
use serde_json::{Value, json};

use crate::jsonrpc::{JsonRpcClient, JsonRpcError};
use crate::session::spawn_temp_app_server;
use crate::turn_model::non_empty;

const PROBE_TIMEOUT: Duration = Duration::from_secs(10);

struct Resolved {
    model: Option<String>,
    config: Value,
}

async fn resolve(client: &JsonRpcClient, cwd: &str) -> Result<Resolved, JsonRpcError> {
    let params = json!({"cwd": cwd, "includeLayers": false});
    let mut read = client.request("config/read", Some(params)).await?;
    let config = read["config"].take();
    if let Some(model) = non_empty(config["model"].as_str()) {
        let model = Some(model.to_owned());
        return Ok(Resolved { model, config });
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
    let model = non_empty(started["model"].as_str()).map(str::to_owned);
    Ok(Resolved { model, config })
}

/// What Codex itself runs `cwd` with, its config layers merged by the app-server.
async fn read(executable: &str, path: &str, cwd: &str) -> Result<Resolved, AdapterError> {
    let read = async {
        let client =
            spawn_temp_app_server(executable, Some(Path::new(cwd)), true, path, None).await?;
        let resolved = resolve(&client, cwd).await;
        client.close();
        Ok(resolved?)
    };
    tokio::time::timeout(PROBE_TIMEOUT, read)
        .await
        .map_err(|_| AdapterError::Timeout("Codex configuration read timed out"))?
}

pub(crate) async fn probe(executable: &str, path: &str, cwd: &str) -> Option<String> {
    match read(executable, path, cwd).await {
        Ok(resolved) => resolved.model,
        Err(error) => {
            tracing::warn!(%error, "could not resolve Codex configured model");
            None
        }
    }
}

pub(crate) async fn configured_defaults(
    executable: &str,
    path: &str,
    cwd: &str,
) -> Result<CliDefaults, AdapterError> {
    let Resolved { model, mut config } = read(executable, path, cwd).await?;
    let Some(name) = model.as_deref() else {
        return Err(AdapterError::Unavailable("Codex did not report a model"));
    };
    let configured: Option<ProviderEffort> =
        serde_json::from_value(config["model_reasoning_effort"].take())?;
    let (_, effort) = known_efforts("codex", name, [], configured.as_ref());
    Ok(CliDefaults { model, effort })
}
