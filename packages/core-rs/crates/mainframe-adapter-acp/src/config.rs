use crate::{AdapterError, Approves, Provider, Result, connection::Wire};
use mainframe_types::{
    adapter::{
        AdapterModel, ControlResponse, EffortLevel, SessionSpawnOptions, clamp_effort_to_supported,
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
    pub(crate) options: Value,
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
        let (target, approves) = select(mode, plan)?;
        // Before the call, so leaving Unattended never approves while the agent answers.
        wire.gates.set_approves(approves);
        if wire.stream.lock_recover().mode.as_deref() != Some(target) {
            wire.call(
                "session/set_mode",
                json!({"sessionId":self.session,"modeId":target}),
            )
            .await
            .inspect_err(|_| wire.gates.set_approves(Approves::Nothing))?;
            wire.stream.lock_recover().mode = Some(target.into());
        }
        self.mode = mode;
        self.plan = plan;
        Ok(())
    }

    /// Whether the agent plans, which it may start by itself.
    pub fn plans(&self, wire: &Wire) -> bool {
        self.plan || wire.stream.lock_recover().plans()
    }

    /// The agent leaves plan mode by itself once it hears, and goes on in `mode`.
    pub fn approve_plan(
        &mut self,
        wire: &Wire,
        provider: &Provider,
        mode: ExecutionMode,
        response: ControlResponse,
    ) -> Result<()> {
        let (target, approves) = match provider.mode {
            Some(select) => select(mode, false)?,
            None => return wire.answer(response),
        };
        let _order = wire.gate_order.lock_recover();
        if !wire.gates.approves_plan(&response) {
            return wire.answer(response);
        }
        // Before the answer, so the agent's first request already meets the new mode.
        wire.gates.set_approves(approves);
        let before = wire.stream.lock_recover().mode.replace(target.into());
        wire.answer(response).inspect_err(|_| {
            wire.stream.lock_recover().mode = before;
            wire.gates.set_approves(Approves::Nothing);
        })?;
        self.mode = mode;
        self.plan = false;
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
