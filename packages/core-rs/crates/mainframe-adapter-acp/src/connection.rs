use crate::{AdapterError, Result, gates::Gates, stream::Stream};
use mainframe_adapter_api::SessionSink;
use mainframe_runtime::{ResolvedPath, process::*};
use mainframe_types::{
    adapter::{ControlResponse, SessionResult},
    sync::LockExt,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{sync::oneshot, time::timeout};
use tracing::Instrument;

pub struct Connection {
    pub pid: i64,
    pub process: ManagedProcess,
    pub wire: Arc<Wire>,
}

struct Turn {
    id: String,
    stopping: bool,
}

struct PendingCall {
    send: oneshot::Sender<Result<Value>>,
    auto_approve: Option<bool>,
}

pub struct Wire {
    gate_order: Mutex<()>,
    stdin: StdinWriter,
    pending: Mutex<HashMap<String, PendingCall>>,
    turn: Mutex<Option<Turn>>,
    pub stream: Mutex<Stream>,
    pub gates: Gates,
    pub sink: Option<Arc<dyn SessionSink>>,
    login_hint: &'static str,
}

impl Connection {
    pub fn start(
        exe: &str,
        path: &ResolvedPath,
        provider: &crate::Provider,
        options: &mainframe_types::adapter::SessionOptions,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> Result<Self> {
        let mut child = cli_command(exe, path)
            .args(provider.args)
            .current_dir(&options.project_path)
            .stderr(std::process::Stdio::null())
            .spawn()?;
        let pid = i64::from(
            child
                .id()
                .ok_or(AdapterError::Invariant("Missing ACP process ID"))?,
        );
        let stdout = child
            .stdout
            .take()
            .ok_or(AdapterError::Invariant("Missing ACP stdout"))?;
        let wire = Arc::new(Wire {
            stdin: spawn_stdin_writer(child.stdin.take()),
            pending: Mutex::default(),
            turn: Mutex::default(),
            gate_order: Mutex::default(),
            stream: Mutex::new(Stream::new(options)),
            gates: Gates::default(),
            sink,
            login_hint: provider.login_hint,
        });
        let reader = wire.clone();
        let span = tracing::info_span!("adapter_session",adapter=provider.id,session_id=%options.mainframe_chat_id);
        let pump = spawn_line_pump(stdout, move |line| span.in_scope(|| reader.receive(&line)));
        let process = ManagedProcess::spawn(child, vec![pump]);
        let exit = process.exit();
        let observer = wire.clone();
        tokio::spawn(
            async move {
                let code = exit.wait().await;
                observer.pending.lock_recover().clear();
                observer.cancel_gates();
                if let Some(s) = &observer.sink
                    && observer.stream.lock_recover().live
                {
                    s.on_exit(code)
                }
            }
            .in_current_span(),
        );
        Ok(Self { pid, process, wire })
    }
    pub async fn shutdown(&self) -> Result<()> {
        self.process.signal(Signal::Term);
        if timeout(Duration::from_secs(2), self.process.exit().wait())
            .await
            .is_err()
        {
            self.process.signal(Signal::Kill);
            timeout(Duration::from_secs(3), self.process.exit().wait())
                .await
                .map_err(|_| AdapterError::Timeout("ACP process did not stop"))?;
        }
        Ok(())
    }
}

impl Wire {
    pub fn write(&self, frame: Value) -> Result<()> {
        let mut bytes = serde_json::to_vec(&frame)?;
        bytes.push(b'\n');
        self.stdin
            .try_write(bytes)
            .map_err(|_| AdapterError::DeliveryRejected("Cannot write to the ACP agent".into()))
    }
    pub async fn call(&self, method: &str, params: Value) -> Result<Value> {
        self.call_with_policy(method, params, None).await
    }

    pub async fn set_mode(&self, session: &str, target: &str, auto_approve: bool) -> Result<()> {
        self.call_with_policy(
            "session/set_mode",
            json!({"sessionId":session,"modeId":target}),
            Some(auto_approve),
        )
        .await?;
        Ok(())
    }

    async fn call_with_policy(
        &self,
        method: &str,
        params: Value,
        auto_approve: Option<bool>,
    ) -> Result<Value> {
        let id = nanoid::nanoid!();
        let (send, recv) = oneshot::channel();
        self.pending
            .lock_recover()
            .insert(id.clone(), PendingCall { send, auto_approve });
        let request = json!({"jsonrpc":"2.0","id":id,"method":method,"params":params});
        let result = async {
            self.write(request)?;
            timeout(Duration::from_secs(30), recv)
                .await
                .map_err(|_| AdapterError::Timeout("ACP request timed out"))?
                .map_err(|_| AdapterError::Unavailable("ACP agent exited before responding"))?
        }
        .await;
        self.pending.lock_recover().remove(&id);
        result
    }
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
            self.cancel_gates();
            return Ok(Some(id));
        }
        Ok(None)
    }
    pub fn stop_if_stuck(&self, id: &str, process: &ManagedProcess) {
        let turn = self.turn.lock_recover();
        if turn.as_ref().is_some_and(|t| t.id == id && t.stopping) {
            process.signal(Signal::Kill);
        }
    }
    fn cancel_gates(&self) {
        self.gates.cancel(self, None);
    }
    pub fn answer(&self, response: ControlResponse) -> Result<()> {
        self.gates.answer(self, response)
    }
    fn receive(&self, line: &str) {
        let Ok(frame) = serde_json::from_str::<Value>(line) else {
            return;
        };
        let p = &frame["params"];
        match frame["method"].as_str() {
            Some("$/cancel_request") => self.gates.cancel(self, Some(&p["requestId"])),
            Some("session/update") => self.stream.lock_recover().update(p, self.sink.as_deref()),
            Some(method) if frame.get("id").is_some() => {
                let _order = self.gate_order.lock_recover();
                self.gates.request(self, method, frame["id"].clone(), p)
            }
            None => self.response(frame),
            _ => {}
        }
    }
    fn response(&self, frame: Value) {
        let Some(id) = frame["id"].as_str() else {
            return;
        };
        let result = if let Some(error) = frame.get("error") {
            Err(AdapterError::Unavailable(match error["code"].as_i64() {
                Some(-32000) => self.login_hint,
                Some(-32002) => "This session is unavailable in the ACP agent.",
                _ => "The ACP agent rejected the request. Check the selected model and mode.",
            }))
        } else {
            frame
                .get("result")
                .cloned()
                .ok_or(AdapterError::Invariant("Invalid ACP reply"))
        };
        if let Some(call) = self.pending.lock_recover().remove(id) {
            // The next frame can carry a permission request before the mode caller wakes.
            if let Some(auto_approve) = call.auto_approve
                && result.is_ok()
            {
                self.gates.set_auto_approve(auto_approve);
            }
            if call.send.send(result).is_err() {
                tracing::debug!("ACP reply arrived after its caller left");
            }
            return;
        }
        if self.turn.lock_recover().as_ref().map(|t| t.id.as_str()) != Some(id) {
            return;
        }
        self.cancel_gates();
        self.stream.lock_recover().end_turn(self.sink.as_deref());
        *self.turn.lock_recover() = None;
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
        total_cost_usd: None,
        usage: None,
        context_tokens: None,
        subtype: Some(subtype.into()),
        is_error: Some(error.is_some()),
        result: error,
    }
}
