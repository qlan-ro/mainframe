//! A service whose chats can reach a fake computer helper.

use std::sync::Arc;
use std::time::Duration;

use mainframe_computer::fake::{AcceptAnyPeer, FakeHelper};
use mainframe_computer::{ComputerConfig, ComputerUse, Timing};
use mainframe_types::computer::ComputerState;
use mainframe_types::settings_kv::MemorySettings;
use serde_json::{Value, json};
use tokio::sync::watch;

use crate::protocol::RpcReply;
use crate::service::OrchestrationService;
use crate::test_support::{FakePort, service_with_tasks};
use crate::test_tasks::FakeTasks;

pub(crate) struct Computer {
    pub svc: Arc<OrchestrationService>,
    pub port: FakePort,
    pub tasks: FakeTasks,
    pub helper: FakeHelper,
    pub computer: Arc<ComputerUse>,
    pub settings: Arc<MemorySettings>,
    _dir: tempfile::TempDir,
}

impl Computer {
    /// `chat` is mid-turn, and the helper is connected.
    pub(crate) async fn start() -> Self {
        let port = FakePort::new();
        let mut chat = port.add_chat("chat");
        chat.working = true;
        port.put(chat);
        let tasks = FakeTasks::default();
        let (svc, _) = service_with_tasks(port.clone(), tasks.clone(), "chat");
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("computer/helper.sock");
        let helper = FakeHelper::start(&socket).unwrap();
        let (changed, mut changes) = watch::channel(());
        let settings = MemorySettings::default().with("general", "computerUse.enabled", "true");
        let settings = Arc::new(settings);
        let computer = ComputerUse::new(ComputerConfig {
            socket,
            daemon_version: "test".into(),
            supported: true,
            settings: settings.clone(),
            peer: Arc::new(AcceptAnyPeer),
            timing: Timing {
                retry: Duration::from_millis(20),
                ..Timing::default()
            },
            on_change: Box::new(move |_| changed.send_replace(())),
        });
        computer.start().unwrap();
        svc.attach_computer(computer.clone());
        while computer.state_of("chat").await != ComputerState::Ready {
            changes.changed().await.unwrap();
        }
        Self {
            svc,
            port,
            tasks,
            helper,
            computer,
            settings,
            _dir: dir,
        }
    }

    /// One JSON-RPC request with `chat`'s credential, which stays the same
    /// from call to call as it does for a real process.
    pub(crate) async fn rpc(&self, chat: &str, method: &str, params: Value) -> Value {
        let session = format!("session-{chat}");
        let caller = self.svc.credentials().caller_for_test(chat, &session);
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        match self.svc.handle(&caller, body.to_string().as_bytes()).await {
            RpcReply::Response(mut reply) => reply["result"].take(),
            other => panic!("{other:?}"),
        }
    }

    pub(crate) async fn call(&self, chat: &str, tool: &str, args: Value) -> Value {
        let params = json!({ "name": tool, "arguments": args });
        self.rpc(chat, "tools/call", params).await
    }

    pub(crate) async fn computer_tools(&self, chat: &str) -> usize {
        let tools = self.tools(chat).await;
        let named = tools.iter().filter(|name| name.starts_with("computer_"));
        named.count()
    }

    pub(crate) async fn tools(&self, chat: &str) -> Vec<String> {
        let list = self.rpc(chat, "tools/list", json!({})).await;
        let tools = list["tools"].as_array().unwrap();
        let named = tools.iter().filter_map(|tool| tool["name"].as_str());
        named.map(str::to_owned).collect()
    }

    pub(crate) async fn approve(&self, mode: &str) {
        let args = json!({ "app": "com.apple.Notes", "mode": mode });
        let reply = self.call("chat", "computer_request_app", args).await;
        assert_eq!(reply["structuredContent"]["state"], "active", "{reply}");
    }

    /// Looks, and returns the observation's id.
    pub(crate) async fn look(&self) -> String {
        let seen = self.call("chat", "computer_observe", json!({})).await;
        let text = seen["content"][0]["text"].as_str().unwrap();
        let (_, rest) = text.split_once("observationId: ").unwrap();
        rest.lines().next().unwrap().to_owned()
    }
}
