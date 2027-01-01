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
    /// The agent's own name for the turn a prompt started.
    name: Option<String>,
    /// How that turn ended, told before the reply to its prompt.
    ended: Option<Value>,
}

impl Turn {
    fn new(id: String, own: bool) -> Self {
        Self {
            id,
            stopping: false,
            own,
            name: None,
            ended: None,
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Asking<'a> {
    Chat,
    Agent(&'a str),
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
        *turn = Some(Turn::new(id, false));
        Ok(())
    }
    /// Who asks: the chat's session, or one of the agent's own agents, which has its own.
    pub fn asking<'a>(&self, request: &'a Value) -> Option<Asking<'a>> {
        let stream = self.stream.lock_recover();
        let background = self.background.lock_recover();
        let ours = |id: &str| stream.live && stream.session.as_deref() == Some(id);
        let sender = request["sessionId"].as_str()?;
        let named = &request["toolCall"]["_meta"]["x.ai/requestingSessionId"];
        let asking = named.as_str().unwrap_or(sender);
        if !ours(sender) && !background.holds_agent(sender) {
            return None;
        }
        if ours(asking) {
            return Some(Asking::Chat);
        }
        (stream.live && background.holds_agent(asking)).then_some(Asking::Agent(asking))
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
        if turn.is_none() && self.gates.asks_plan() {
            drop(turn);
            self.gates.cancel_all(self);
            // Grok may go on from the refused plan at once.
            self.write(
                json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":session}}),
            )?;
            self.settle(Ok(json!({"stopReason":"cancelled"})));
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

    /// The agent runs the turn it calls `name`: the prompt's own, or one it started by itself.
    /// The latter can come before the reply to a prompt whose turn is over.
    pub fn turn_runs(&self, name: &str) {
        let mut turn = self.turn.lock_recover();
        let ended = match turn.as_mut() {
            None => None,
            Some(t) if t.own => return,
            Some(t) => {
                let another = t.name.as_deref() != Some(name);
                t.name = Some(name.into());
                match t.ended.take_if(|_| another) {
                    None => return,
                    ended => ended,
                }
            }
        };
        let next = Turn::new(name.into(), true);
        if let Some(result) = ended {
            drop(turn);
            self.end_turn(Ok(result), Some(next));
        } else {
            *turn = Some(next);
        }
        self.background.lock_recover().turn_started();
    }
    /// A turn is over. One of the agent's own ends here under any `name`: Grok completes it
    /// under another name than it starts it.
    pub fn turn_ended(&self, name: &Value, result: Value) {
        let mut turn = self.turn.lock_recover();
        match turn.as_mut() {
            Some(t) if t.own => {
                drop(turn);
                self.end_turn(Ok(result), None);
            }
            Some(t) if name.is_string() && t.name.as_deref() == name.as_str() => {
                t.ended = Some(result);
            }
            _ => {}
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
            if let Ok(late) = &result {
                let stream = self.stream.lock_recover();
                stream.context(&late["_meta"], self.sink.as_deref());
            }
            return;
        }
        self.end_turn(result, None);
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

    fn end_turn(&self, result: Result<Value>, next: Option<Turn>) {
        self.gates.end_turn(self);
        let mut stream = self.stream.lock_recover();
        stream.end_turn(self.sink.as_deref());
        if let Ok(reply) = &result {
            stream.context(&reply["_meta"], self.sink.as_deref());
        }
        drop(stream);
        *self.turn.lock_recover() = next;
        self.settle(result);
    }

    /// The chat is at rest again, also after a plan that no turn asked for.
    pub(crate) fn settle(&self, result: Result<Value>) {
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
