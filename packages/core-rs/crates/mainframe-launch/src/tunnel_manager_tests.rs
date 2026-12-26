use super::*;
use crate::test_support::{
    SignalLog, recorder, recording_signal, wait_until_trapped, write_chatty_cloudflared,
    write_counting_cloudflared, write_fake_cloudflared, write_ready_term_ignoring_cloudflared,
    write_silent_cloudflared, write_term_ignoring_cloudflared,
};
use std::sync::Mutex;

fn stopped_labels(events: &Arc<Mutex<Vec<DaemonEvent>>>) -> Vec<String> {
    events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            DaemonEvent::TunnelStatus {
                state: TunnelState::Stopped,
                label,
                ..
            } => Some(label.clone()),
            _ => None,
        })
        .collect()
}

/// Serve one canned HTTP response per connection, returning the base URL.
async fn serve_canned(status_line: &'static str, body: &'static str) -> String {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut buf = [0u8; 1024];
            let _ = socket.read(&mut buf).await;
            let response = format!(
                "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = socket.write_all(response.as_bytes()).await;
            let _ = socket.shutdown().await;
        }
    });
    format!("http://{addr}")
}

fn insert_ready(manager: &TunnelManager, label: &str, url: &str) {
    manager.tunnels.insert(
        label.to_string(),
        ManagedTunnel {
            process: TunnelProcess::exited_for_test(),
            url: url.to_string(),
            ready: true,
            dns_verified: Some(true),
        },
    );
}

use crate::process::{ManagedChildEntry, ManagedChildKind};
use mainframe_types::BoxFuture;

struct RecordingRegistry {
    added: Mutex<Vec<ManagedChildEntry>>,
    removed: Mutex<Vec<i64>>,
}

impl RecordingRegistry {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            added: Mutex::new(vec![]),
            removed: Mutex::new(vec![]),
        })
    }
    fn added(&self) -> Vec<ManagedChildEntry> {
        self.added.lock().unwrap().clone()
    }
    fn removed(&self) -> Vec<i64> {
        self.removed.lock().unwrap().clone()
    }
}

impl ChildRegistryPort for RecordingRegistry {
    fn add(&self, entry: ManagedChildEntry) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            self.added.lock().unwrap().push(entry);
        })
    }
    fn remove(&self, pid: i64) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            self.removed.lock().unwrap().push(pid);
        })
    }
    fn list(&self) -> BoxFuture<'_, Vec<ManagedChildEntry>> {
        Box::pin(async { vec![] })
    }
}

fn manager_with(config: TunnelConfig, registry: Arc<dyn ChildRegistryPort>) -> TunnelManager {
    let mut manager = TunnelManager::with_config(None, config);
    manager.registry = registry;
    manager
}

/// Spawns `start` for `label` in a task and waits until its child is
/// recorded, returning the task and the child's pid.
async fn start_until_spawned(
    manager: &Arc<TunnelManager>,
    registry: &RecordingRegistry,
    label: &'static str,
) -> (
    tokio::task::JoinHandle<Result<String, TunnelStartError>>,
    u32,
) {
    let start_manager = manager.clone();
    let task = tokio::spawn(async move { start_manager.start(4173, label, None).await });
    let mut pid = None;
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(10),
        async || {
            pid = registry.added().first().map(|entry| entry.pid as u32);
            pid.is_some()
        },
    )
    .await
    .expect("cloudflared child should spawn");
    let pid = pid.unwrap();
    (task, pid)
}

fn signal_manager(
    bin: String,
    stop_grace: Duration,
    registry: Arc<RecordingRegistry>,
) -> (Arc<TunnelManager>, SignalLog) {
    let config = TunnelConfig {
        cloudflared_bin: bin,
        start_timeout: Duration::from_secs(10),
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(60),
        stop_grace,
        ..TunnelConfig::default()
    };
    let mut manager = manager_with(config, registry);
    let (signal, signals) = recording_signal();
    manager.set_signal(signal);
    (Arc::new(manager), signals)
}

async fn assert_pid_gone(pid: u32) {
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(10),
        async || !(mainframe_runtime::process::is_alive(pid)),
    )
    .await
    .expect("the stopped child must no longer exist");
}

#[path = "tunnel_manager/behavior_tests.rs"]
mod behavior;
#[path = "tunnel_manager/shutdown_tests.rs"]
mod shutdown;

#[path = "tunnel_manager/dns_identity_tests.rs"]
mod dns_identity_tests;
#[path = "tunnel_manager/shutdown_gate_tests.rs"]
mod shutdown_gate_tests;
