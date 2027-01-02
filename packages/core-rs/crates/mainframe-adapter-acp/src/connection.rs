use crate::{
    AdapterError, Result,
    gates::Gates,
    grok::{background::Background, events},
    stream::Stream,
    turn::Turn,
};
use mainframe_adapter_api::SessionSink;
use mainframe_runtime::{ResolvedPath, process::*};
use mainframe_types::{adapter::ControlResponse, sync::LockExt};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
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

pub struct Wire {
    pub(crate) gate_order: Mutex<()>,
    stdin: StdinWriter,
    pub(crate) pending: Mutex<HashMap<String, oneshot::Sender<Result<Value>>>>,
    pub(crate) turn: Mutex<Option<Turn>>,
    pub background: Mutex<Background>,
    pub stream: Mutex<Stream>,
    pub gates: Gates,
    pub sink: Option<Arc<dyn SessionSink>>,
    pub project: PathBuf,
    pub(crate) dialect: crate::Dialect,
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
            .envs(provider.env.iter().copied())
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
            background: Mutex::default(),
            gate_order: Mutex::default(),
            stream: Mutex::new(Stream::new(options, provider.dialect.withheld)),
            gates: Gates::default(),
            sink,
            project: PathBuf::from(&options.project_path),
            dialect: provider.dialect,
        });
        let reader = wire.clone();
        let span = tracing::info_span!("adapter_session",adapter=provider.id,session_id=%options.mainframe_chat_id);
        let pump = spawn_line_pump(stdout, move |line| span.in_scope(|| reader.receive(&line)));
        let process = ManagedProcess::spawn(child, vec![pump]);
        tokio::spawn(wire.clone().end_with(process.exit()).in_current_span());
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
    async fn end_with(self: Arc<Self>, exit: ExitLatch) {
        let code = exit.wait().await;
        self.pending.lock_recover().clear();
        self.gates.cancel_all(&self);
        let Some(sink) = &self.sink else { return };
        {
            let mut stream = self.stream.lock_recover();
            if !stream.live {
                return;
            }
            stream.flush(Some(&**sink));
        }
        sink.on_exit(code)
    }
    pub fn write(&self, frame: Value) -> Result<()> {
        let mut bytes = serde_json::to_vec(&frame)?;
        bytes.push(b'\n');
        self.stdin
            .try_write(bytes)
            .map_err(|_| AdapterError::DeliveryRejected("Cannot write to the ACP agent".into()))
    }
    pub async fn call(&self, method: &str, params: Value) -> Result<Value> {
        let id = nanoid::nanoid!();
        let (send, recv) = oneshot::channel();
        self.pending.lock_recover().insert(id.clone(), send);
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
    pub fn answer(&self, response: ControlResponse) -> Result<()> {
        self.gates.answer(self, response)
    }
    fn receive(&self, line: &str) {
        let Ok(frame) = serde_json::from_str::<Value>(line) else {
            return;
        };
        let p = &frame["params"];
        match frame["method"].as_str() {
            Some("$/cancel_request") => {
                let _order = self.gate_order.lock_recover();
                if self.gates.withdraw(self, &p["requestId"]) && !self.busy() {
                    self.settle(Ok(json!({"stopReason":"cancelled"})));
                }
            }
            Some("session/update") => self.stream.lock_recover().update(p, self.sink.as_deref()),
            Some(method) if frame.get("id").is_some() => {
                let _order = self.gate_order.lock_recover();
                self.gates.request(self, method, frame["id"].clone(), p)
            }
            Some(name) => {
                if let Some(method) = events::method(name) {
                    events::receive(self, method, p);
                }
            }
            None => self.response(frame),
        }
    }
}
