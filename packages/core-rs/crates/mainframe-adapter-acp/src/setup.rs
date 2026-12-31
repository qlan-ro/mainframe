use crate::{AdapterError, Provider, Result, connection::Wire};
use mainframe_types::{
    adapter::{
        AdapterModel, EffortLevel, FILE_LINKS_PROMPT, SessionOptions, SessionSpawnOptions,
        clamp_effort_to_supported,
    },
    model_choice::{SessionEffort, inherits_model},
    settings::ExecutionMode,
    sync::LockExt,
};
use serde_json::{Value, json};

pub struct Config {
    pub session: String,
    pub model: Option<String>,
    pub images: bool,
    pub mode: ExecutionMode,
    pub plan: bool,
    options: Value,
}

impl Wire {
    async fn initialize(
        &self,
        target: &SessionOptions,
        spawn: Option<&SessionSpawnOptions>,
    ) -> Result<(Value, Value)> {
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
        let caps = init["agentCapabilities"].clone();
        let mut params = json!({"cwd":target.project_path,"mcpServers":[]});
        if let Some(prompt) = spawn
            .and_then(|s| s.system_prompt.as_deref())
            .filter(|s| !s.is_empty())
        {
            if !caps["sessionCapabilities"]["systemPrompt"].is_object() {
                return Err(AdapterError::Unsupported(
                    "append custom system instructions with this ACP agent",
                ));
            }
            params["systemPrompt"] =
                json!({"mode":"append","content":[{"type":"text","text":prompt}]});
        }
        Ok((caps, params))
    }

    pub async fn open(
        &self,
        target: &SessionOptions,
        spawn: Option<&SessionSpawnOptions>,
        history: bool,
    ) -> Result<Config> {
        let (caps, mut params) = self.initialize(target, spawn).await?;
        if !history && caps["_meta"]["antigravity"]["systemPrompt"]["append"] == true {
            params["_meta"] = json!({"antigravity":{"systemPrompt":{"append":FILE_LINKS_PROMPT}}});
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

impl Config {
    pub async fn configure(
        &mut self,
        wire: &Wire,
        provider: &Provider,
        models: &[AdapterModel],
        spawn: Option<&SessionSpawnOptions>,
    ) -> Result<()> {
        let mode = spawn
            .and_then(|s| s.permission_mode)
            .unwrap_or(ExecutionMode::Default);
        let plan = spawn.and_then(|s| s.plan_mode).unwrap_or(false);
        let requested = spawn.and_then(|s| s.model.as_deref());
        let mut effort = spawn.and_then(|s| s.tuning.as_ref()?.effort);
        if let Some(model) = requested.filter(|m| !inherits_model(Some(m))) {
            self.set_model(wire, models, model).await?;
        } else {
            self.model = self.current("model").map(String::from);
            effort = effort.and_then(|wanted| self.offered_effort(wanted));
        }
        if let Some(effort) = effort {
            self.set_effort(wire, effort).await?;
        }
        self.set_mode(wire, provider, mode, plan).await
    }

    pub async fn set_mode(
        &mut self,
        wire: &Wire,
        provider: &Provider,
        mode: ExecutionMode,
        plan: bool,
    ) -> Result<()> {
        let Some(select) = provider.mode else {
            return if mode == ExecutionMode::Default && !plan {
                Ok(())
            } else {
                Err(AdapterError::Unsupported(
                    "change this agent's execution mode",
                ))
            };
        };
        let target = select(mode, plan)?;
        let current = &self.options["modes"]["currentModeId"];
        let auto_approve = provider.id == "agy" && mode == ExecutionMode::Yolo && !plan;
        // Before the call, so leaving Unattended never approves while the agent answers.
        wire.gates.set_auto_approve(auto_approve);
        if current != target {
            wire.call(
                "session/set_mode",
                json!({"sessionId":self.session,"modeId":target}),
            )
            .await
            .inspect_err(|_| wire.gates.set_auto_approve(false))?;
            self.options["modes"] = json!({"currentModeId":target});
        }
        self.mode = mode;
        self.plan = plan;
        Ok(())
    }

    fn option(&self, key: &str) -> Option<&Value> {
        self.options["configOptions"]
            .as_array()?
            .iter()
            .find(|o| o["id"] == key || o["category"] == key)
    }

    fn current(&self, key: &str) -> Option<&str> {
        self.option(key)?["currentValue"].as_str()
    }

    /// `wanted`, or the level closest to it that the session's own model offers.
    fn offered_effort(&self, wanted: EffortLevel) -> Option<EffortLevel> {
        let option = self.option("thought_level")?;
        let offered: Vec<_> = entries(&option["options"])?
            .into_iter()
            .filter_map(|o| level(&o["value"]))
            .collect();
        clamp_effort_to_supported(wanted, &offered, level(&option["currentValue"]))
    }

    pub fn effort(&self) -> SessionEffort {
        let level = self
            .option("thought_level")
            .and_then(|o| level(&o["currentValue"]));
        SessionEffort {
            model: self.model.clone(),
            applied: Some(level),
            next: Some(level),
        }
    }

    pub async fn set_model(
        &mut self,
        wire: &Wire,
        models: &[AdapterModel],
        model: &str,
    ) -> Result<()> {
        let label = models
            .iter()
            .find(|m| m.id == model)
            .map(|m| m.label.as_str());
        self.select(wire, "model", model, label).await?;
        self.model = Some(model.into());
        Ok(())
    }

    pub async fn set_effort(&mut self, wire: &Wire, level: EffortLevel) -> Result<()> {
        self.select(wire, "thought_level", level.as_str(), None)
            .await
    }

    async fn select(
        &mut self,
        wire: &Wire,
        key: &str,
        id: &str,
        label: Option<&str>,
    ) -> Result<()> {
        let option = self.option(key).ok_or(AdapterError::Unsupported(
            "choose this setting with the ACP agent",
        ))?;
        let target = option_value(&option["options"], id, label).ok_or(
            AdapterError::Unavailable(if key == "model" {
                "This model is unavailable for the signed-in ACP account."
            } else {
                "This thinking level is unavailable for the selected model."
            }),
        )?;
        if option["currentValue"] == target {
            return Ok(());
        }
        let response = wire
            .call(
                "session/set_config_option",
                json!({"sessionId":self.session,"configId":option["id"],"value":target}),
            )
            .await?;
        let updated = &response["configOptions"];
        if !updated.as_array().is_some_and(|list| {
            list.iter()
                .any(|o| o["id"] == option["id"] && o["currentValue"] == target)
        }) {
            return Err(AdapterError::Unavailable(
                "The ACP agent did not confirm the requested setting.",
            ));
        }
        self.options["configOptions"] = updated.clone();
        Ok(())
    }
}

fn level(value: &Value) -> Option<EffortLevel> {
    serde_json::from_value(value.clone()).ok()
}

/// A select's choices, with its groups flattened.
fn entries(options: &Value) -> Option<Vec<&Value>> {
    let choices = options.as_array()?.iter().flat_map(|o| {
        o["options"]
            .as_array()
            .map_or_else(|| std::slice::from_ref(o), Vec::as_slice)
    });
    Some(choices.collect())
}

fn option_value(options: &Value, id: &str, label: Option<&str>) -> Option<String> {
    let entries = entries(options)?;
    let item = entries
        .iter()
        .find(|o| o["value"] == id)
        .or_else(|| label.and_then(|name| entries.iter().find(|o| o["name"] == name)))?;
    item["value"].as_str().map(String::from)
}
