use crate::{AdapterError, Provider, Result, config::Config, connection::Wire};
use mainframe_types::{
    adapter::{FILE_LINKS_PROMPT, SessionOptions, SessionSpawnOptions},
    settings::ExecutionMode,
    sync::LockExt,
};
use serde_json::{Value, json};

impl Wire {
    pub async fn initialize(&self, provider: &Provider) -> Result<Value> {
        let init = self
            .call(
                "initialize",
                json!({
                    "protocolVersion":1,"clientCapabilities":{"elicitation":{"form":{}}},
                    "clientInfo":{"name":"mainframe","version":env!("CARGO_PKG_VERSION")}
                }),
            )
            .await?;
        if init["protocolVersion"] != 1 {
            return Err(AdapterError::Unsupported("speak this ACP version"));
        }
        (provider.supported)(&init)?;
        Ok(init)
    }

    pub async fn open(
        &self,
        provider: &Provider,
        target: &SessionOptions,
        spawn: Option<&SessionSpawnOptions>,
        history: bool,
    ) -> Result<Config> {
        let init = self.initialize(provider).await?;
        let caps = &init["agentCapabilities"];
        let mut params = json!({"cwd":target.project_path,"mcpServers":[]});
        if !history {
            instruct(&mut params, provider, caps, spawn)?;
        }
        let method = if let Some(id) = &target.chat_id {
            params["sessionId"] = json!(id);
            if !history && caps["sessionCapabilities"]["resume"].is_object() {
                "session/resume"
            } else if caps["loadSession"] == true || caps["sessionCapabilities"]["load"].is_object()
            {
                "session/load"
            } else {
                return Err(AdapterError::Unsupported("reload this ACP session"));
            }
        } else {
            "session/new"
        };
        let options = self.call(method, params).await?;
        let session = target
            .chat_id
            .clone()
            .or_else(|| options["sessionId"].as_str().map(String::from))
            .filter(|s| !s.is_empty())
            .ok_or(AdapterError::Invariant("Missing ACP session ID"))?;
        let mut stream = self.stream.lock_recover();
        stream.session = Some(session.clone());
        stream.windows(&options["models"]);
        stream.mode = options["modes"]["currentModeId"].as_str().map(String::from);
        stream.flush(None);
        if !history {
            stream.history.clear()
        }
        Ok(Config {
            session,
            images: caps["promptCapabilities"]["image"] == true,
            options,
            model: None,
            mode: ExecutionMode::Default,
            plan: false,
        })
    }
}

/// What Mainframe adds to the agent's own system prompt, where the agent takes it.
fn instruct(
    params: &mut Value,
    provider: &Provider,
    caps: &Value,
    spawn: Option<&SessionSpawnOptions>,
) -> Result<()> {
    let prompt = spawn
        .and_then(|s| s.system_prompt.as_deref())
        .filter(|s| !s.is_empty());
    if provider.rules {
        let rules: Vec<_> = [Some(FILE_LINKS_PROMPT), prompt]
            .into_iter()
            .flatten()
            .collect();
        params["_meta"] = json!({"rules":rules.join("\n\n")});
        return Ok(());
    }
    if let Some(prompt) = prompt {
        if !caps["sessionCapabilities"]["systemPrompt"].is_object() {
            return Err(AdapterError::Unsupported(
                "append custom system instructions with this ACP agent",
            ));
        }
        params["systemPrompt"] = json!({"mode":"append","content":[{"type":"text","text":prompt}]});
    }
    if caps["_meta"]["antigravity"]["systemPrompt"]["append"] == true {
        params["_meta"] = json!({"antigravity":{"systemPrompt":{"append":FILE_LINKS_PROMPT}}});
    }
    Ok(())
}
