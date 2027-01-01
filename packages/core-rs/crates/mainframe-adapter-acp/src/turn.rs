use crate::{AdapterError, Result, connection::Wire, grok::background::Background};
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_runtime::process::{ManagedProcess, Signal};
use mainframe_types::{adapter::SessionResult, sync::LockExt};
use serde_json::{Value, json};

pub struct Turn {
    id: String,
    stopping: bool,
    /// The agent started it by itself, so no reply to a prompt will end it.
    own: bool,
}

impl Turn {
    fn own(id: String) -> Self {
        Self {
            id,
            stopping: false,
            own: true,
        }
    }
}

impl Wire {
    pub fn busy(&self) -> bool {
        self.turn.lock_recover().is_some()
    }
    pub fn prompt(&self, session: &str, prompt: Vec<Value>) -> Result<()> {
        let mut turn = self.turn.lock_recover();
        if turn.is_some() {
            return Err(AdapterError::DeliveryRejected(
                "The ACP agent is still working".into(),
            ));
        }
        let id = nanoid::nanoid!();
        self.write(json!({"jsonrpc":"2.0","method":"session/prompt","id":id,"params":{"sessionId":session,"prompt":prompt}}))?;
        *turn = Some(Turn {
            id,
            stopping: false,
            own: false,
        });
        Ok(())
    }
    pub fn accepts_gate(&self) -> bool {
        self.turn
            .lock_recover()
            .as_ref()
            .is_some_and(|t| !t.stopping)
    }
    pub fn cancel(&self, session: &str) -> Result<Option<String>> {
        let _order = self.gate_order.lock_recover();
        let mut turn = self.turn.lock_recover();
        if let Some(active) = turn.as_mut()
            && !active.stopping
        {
            self.write(
                json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":session}}),
            )?;
            active.stopping = true;
            let id = active.id.clone();
            drop(turn);
            self.stream.lock_recover().stopping = true;
            self.gates.cancel_all(self);
            return Ok(Some(id));
        }
        Ok(None)
    }
    pub fn stop_if_stuck(&self, id: &str, process: &ManagedProcess) {
        let turn = self.turn.lock_recover();
        if turn.as_ref().is_some_and(|t| t.id == id && t.stopping) {
            if let Some(sink) = &self.sink {
                sink.on_force_stopping();
            }
            process.signal(Signal::Kill);
        }
    }

    pub fn quiescence(&self, of: fn(&Background) -> InputQuiescence) -> InputQuiescence {
        if self.busy() {
            InputQuiescence::Busy
        } else {
            of(&self.background.lock_recover())
        }
    }
    pub fn release_parked(&self) {
        let _order = self.gate_order.lock_recover();
        self.gates.release_parked(self);
    }

    /// A turn that starts while another still ends begins once that one has ended.
    pub fn begin_own_turn(&self, id: &str) {
        *self.running.lock_recover() = Some(id.into());
        let mut turn = self.turn.lock_recover();
        if turn.is_none() {
            *turn = Some(Turn::own(id.into()));
            self.background.lock_recover().turn_started();
        }
    }
    pub fn end_own_turn(&self, result: Value) {
        let turn = self.turn.lock_recover();
        let own = turn.as_ref().filter(|t| t.own).map(|t| t.id.clone());
        drop(turn);
        if let Some(id) = own {
            self.end_turn(Ok(result), Some(&id));
        }
    }

    pub(crate) fn response(&self, frame: Value) {
        let Some(id) = frame["id"].as_str() else {
            return;
        };
        let result = if let Some(error) = frame.get("error") {
            Err(AdapterError::Unavailable(self.refusal(error)))
        } else {
            frame
                .get("result")
                .cloned()
                .ok_or(AdapterError::Invariant("Invalid ACP reply"))
        };
        if let Some(send) = self.pending.lock_recover().remove(id) {
            if send.send(result).is_err() {
                tracing::debug!("ACP reply arrived after its caller left");
            }
            return;
        }
        if self.turn.lock_recover().as_ref().map(|t| t.id.as_str()) != Some(id) {
            return;
        }
        let prompt = result.as_ref().ok().map(|r| r["_meta"]["promptId"].clone());
        self.end_turn(result, prompt.as_ref().and_then(Value::as_str));
    }

    fn refusal(&self, error: &Value) -> &'static str {
        if let Some(known) = (self.dialect.error)(error) {
            return known;
        }
        match error["code"].as_i64() {
            Some(-32000) => self.dialect.login_hint,
            Some(-32002) => "This session is unavailable in the ACP agent.",
            _ => "The ACP agent rejected the request. Check the selected model and mode.",
        }
    }

    /// `ended` is the agent's own name for the turn: a different one that runs by now follows it.
    fn end_turn(&self, result: Result<Value>, ended: Option<&str>) {
        self.gates.end_turn(self);
        let mut stream = self.stream.lock_recover();
        stream.end_turn(self.sink.as_deref());
        if let Ok(reply) = &result {
            stream.context(&reply["_meta"], self.sink.as_deref());
        }
        drop(stream);
        let next = self
            .running
            .lock_recover()
            .take()
            .filter(|running| ended.is_some_and(|ended| ended != running));
        if next.is_some() {
            self.background.lock_recover().turn_started();
        }
        *self.turn.lock_recover() = next.map(Turn::own);
        if let Some(sink) = &self.sink {
            sink.on_result(turn_result(result));
            sink.on_quiescent();
        }
    }
}

fn turn_result(result: Result<Value>) -> SessionResult {
    let (subtype, error) = match result {
        Ok(v) => match v["stopReason"].as_str() {
            Some("end_turn") => ("success", None),
            Some("cancelled") => ("interrupted", None),
            Some("max_tokens") => ("error", Some("The agent reached its token limit.".into())),
            _ => (
                "error",
                Some("The ACP agent stopped before completing the turn.".into()),
            ),
        },
        Err(e) => ("error", Some(e.to_string())),
    };
    SessionResult {
        cut_off: None,
        total_cost_usd: None,
        usage: None,
        context_tokens: None,
        subtype: Some(subtype.into()),
        is_error: Some(error.is_some()),
        result: error,
    }
}
