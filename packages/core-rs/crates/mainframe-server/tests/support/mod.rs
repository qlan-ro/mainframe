//! Integration harness with an in-memory database and a WebSocket client.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]
#![allow(clippy::too_many_lines, reason = "Shared test helpers")]
#![allow(unused_imports, reason = "Only the tunnel tests choose a stub")]

pub mod barrier_adapter;
pub mod facade;
mod options;
pub mod raw_http;
pub mod settings_http;
pub mod tool_timing_adapter;
pub mod tunnel_stub;
pub mod voice;
pub mod voice_provider;

use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use dashmap::DashMap;
use mainframe_db::DatabaseManager;
use mainframe_server::ctx::{AppCtx, GitFactory, Services};
use mainframe_server::db::Db;
use mainframe_server::{build_app_with, spawn_broadcast_pump};
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use mainframe_types::events::DaemonEvent;
use options::build_port_tunnels;
pub use options::{TestServerOptions, TunnelStub, VoiceServices};
use tempfile::TempDir;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

pub struct TestServer {
    pub addr: SocketAddr,
    pub ctx: Arc<AppCtx>,
    data_dir: TempDir,
}

/// Spawn `build_app` on `127.0.0.1:0` with a fully real AppCtx (in-memory SQLite
/// via the Db actor, real AttachmentStore/PushService/FileWatcherService). Serves
/// with connect-info so the auth middleware + WS upgrade can read the peer IP.
pub async fn spawn_test_server(auth_secret: Option<String>) -> TestServer {
    spawn_test_server_with(TestServerOptions {
        auth_secret,
        ..TestServerOptions::default()
    })
    .await
}

pub async fn spawn_test_server_with(opts: TestServerOptions) -> TestServer {
    let TestServerOptions {
        auth_secret,
        tunnel,
        port,
        facade_heartbeat_interval_ms,
        voice,
        personal_worker,
        strict_auth,
        shared_bot,
    } = opts;
    let data_dir = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let (broadcast, _keepalive) = tokio::sync::broadcast::channel::<DaemonEvent>(1024);
    let watcher_tx = broadcast.clone();
    let watcher = FileWatcherService::new(move |event| {
        let _ = watcher_tx.send(event);
    });
    let port_tunnels = tunnel.map(|stub| build_port_tunnels(data_dir.path(), stub, &broadcast));
    let ctx = Arc::new(
        voice
            .test_builder(db, data_dir.path())
            .git(GitFactory)
            .services(Services {
                attachments: Arc::new(AttachmentStore::new(data_dir.path().join("attachments"))),
                push: Arc::new(PushService::new()),
                watcher: Arc::new(watcher),
            })
            .broadcast(broadcast)
            .adapter_registry(Arc::new(mainframe_adapter_api::AdapterRegistry::new()))
            .background_tasks(Arc::new(
                mainframe_background_tasks::tracker::BackgroundTaskTracker::new(),
            ))
            .claude_workflows(Arc::new(
                mainframe_claude_workflows::store::ClaudeWorkflowStore::new(),
            ))
            .port_tunnels(port_tunnels.unwrap_or_else(|| {
                Arc::new(mainframe_launch::PortTunnelRegistry::new(Arc::new(
                    mainframe_launch::TunnelManager::new(None),
                )))
            }))
            .automations(None)
            .personal_worker(personal_worker)
            .version("0.0.0-test".to_string())
            .port(port)
            .auth_secret(auth_secret)
            .strict_auth(strict_auth)
            .resolved_path(mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"))
            .tunnel_url(Arc::new(std::sync::RwLock::new(None)))
            .ws_clients(Arc::new(DashMap::new()))
            .facade_hub(Arc::new(mainframe_server::FacadeHub::default()))
            .facade_heartbeat_interval_ms(facade_heartbeat_interval_ms)
            .build()
            .unwrap(),
    );
    spawn_broadcast_pump(Arc::clone(&ctx));

    let app = build_app_with(Arc::clone(&ctx), shared_bot);
    let app = app.into_make_service_with_connect_info::<SocketAddr>();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await });

    TestServer {
        addr,
        ctx,
        data_dir,
    }
}

impl TestServer {
    pub fn http_url(&self, path: &str) -> String {
        format!("http://{}{}", self.addr, path)
    }

    /// Register a device and return a token minted at its current auth epoch.
    pub async fn register_device_token(&self, secret: &str, device_id: &str) -> String {
        let did = device_id.to_string();
        let epoch = self
            .ctx
            .core
            .db
            .call(move |db| {
                db.devices.add(&did, "Test Device")?;
                db.devices.increment_auth_epoch(&did)
            })
            .await
            .unwrap();
        mainframe_runtime::auth::generate_token(secret, device_id, Some(epoch))
    }

    /// Create a project row and return its generated id.
    pub async fn create_project(&self, path: &str) -> String {
        let path = path.to_string();
        self.ctx
            .core
            .db
            .call(move |db| db.projects.create(&path, None))
            .await
            .unwrap()
            .id
    }
}

/// Minimal RFC-6455 text-frame client over a raw `TcpStream`.
pub struct WsClient {
    stream: BufReader<TcpStream>,
}

impl WsClient {
    /// Perform the upgrade handshake. Returns `Err(status)` if the server does
    /// not answer `101` (e.g. a `401` auth rejection).
    pub async fn connect(
        addr: SocketAddr,
        target: &str,
        forwarded_for: Option<&str>,
    ) -> Result<Self, u16> {
        Self::connect_with(addr, target, forwarded_for, &[]).await
    }

    /// Same as `connect`, plus arbitrary extra headers on the upgrade request
    /// (e.g. `Accept-Encoding`, to prove compression never reaches the WS path).
    /// A `Host` among them replaces the server's address.
    pub async fn connect_with(
        addr: SocketAddr,
        target: &str,
        forwarded_for: Option<&str>,
        extra_headers: &[(&str, &str)],
    ) -> Result<Self, u16> {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        let mut request = format!(
            "GET {target} HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
             Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n"
        );
        if let Some(xff) = forwarded_for {
            request.push_str(&format!("X-Forwarded-For: {xff}\r\n"));
        }
        if !extra_headers.iter().any(|(name, _)| *name == "Host") {
            request.push_str(&format!("Host: {addr}\r\n"));
        }
        for (name, value) in extra_headers {
            request.push_str(&format!("{name}: {value}\r\n"));
        }
        request.push_str("\r\n");
        stream.write_all(request.as_bytes()).await.unwrap();

        let mut reader = BufReader::new(stream);
        let mut status_line = String::new();
        reader.read_line(&mut status_line).await.unwrap();
        let code: u16 = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        let mut line = String::new();
        while reader.read_line(&mut line).await.unwrap() > "\r\n".len() {
            line.clear();
        }
        if code != 101 {
            return Err(code);
        }
        Ok(Self { stream: reader })
    }

    /// Send a text frame (client frames are masked, per spec).
    pub async fn send_text(&mut self, text: &str) {
        let payload = text.as_bytes();
        let key = [0x12u8, 0x34, 0x56, 0x78];
        let mut frame = vec![0x81u8];
        let len = payload.len();
        if len < 126 {
            frame.push(0x80 | len as u8);
        } else if len < 65536 {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(len as u16).to_be_bytes());
        } else {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(len as u64).to_be_bytes());
        }
        frame.extend_from_slice(&key);
        for (i, b) in payload.iter().enumerate() {
            frame.push(b ^ key[i % 4]);
        }
        self.stream.get_mut().write_all(&frame).await.unwrap();
    }

    /// Send a serializable JSON event.
    pub async fn send_json(&mut self, value: &serde_json::Value) {
        self.send_text(&value.to_string()).await;
    }

    /// Read the next text frame's payload, skipping ping/pong; `None` on close.
    pub async fn read_text(&mut self) -> Option<String> {
        loop {
            let b0 = self.next_byte().await?;
            let b1 = self.next_byte().await?;
            let opcode = b0 & 0x0F;
            let masked = b1 & 0x80 != 0;
            let len = match b1 & 0x7F {
                126 => {
                    let mut b = [0u8; 2];
                    self.fill(&mut b).await?;
                    u16::from_be_bytes(b) as usize
                }
                127 => {
                    let mut b = [0u8; 8];
                    self.fill(&mut b).await?;
                    u64::from_be_bytes(b) as usize
                }
                n => n as usize,
            };
            let mut mask = [0u8; 4];
            if masked {
                self.fill(&mut mask).await?;
            }
            let mut payload = vec![0u8; len];
            self.fill(&mut payload).await?;
            if masked {
                for (i, b) in payload.iter_mut().enumerate() {
                    *b ^= mask[i % 4];
                }
            }
            match opcode {
                0x1 => return Some(String::from_utf8_lossy(&payload).into_owned()),
                0x8 => return None,
                _ => continue,
            }
        }
    }

    /// Read the next frame as JSON, failing the test on timeout.
    pub async fn read_event(&mut self) -> serde_json::Value {
        let text = tokio::time::timeout(Duration::from_secs(2), self.read_text())
            .await
            .expect("timed out waiting for a ws frame")
            .expect("ws closed unexpectedly");
        serde_json::from_str(&text).expect("ws frame must be JSON")
    }

    /// Read frames until one with `type == wanted` arrives (bounded). The ceiling
    /// is generous because the `file:changed` path rides the `notify` backend,
    /// whose registration + event delivery latency balloons under the CPU
    /// contention of the full parallel workspace test run; fast events still
    /// return immediately.
    pub async fn wait_for(&mut self, wanted: &str) -> serde_json::Value {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            let text = tokio::time::timeout(remaining, self.read_text())
                .await
                .unwrap_or_else(|_| panic!("timed out waiting for `{wanted}`"))
                .expect("ws closed while waiting");
            let value: serde_json::Value = serde_json::from_str(&text).unwrap();
            if value.get("type").and_then(|t| t.as_str()) == Some(wanted) {
                return value;
            }
        }
    }

    /// Assert no frame with `type == unwanted` arrives within `window`.
    pub async fn assert_absent(&mut self, unwanted: &str, window: Duration) {
        let deadline = tokio::time::Instant::now() + window;
        loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                return;
            }
            match tokio::time::timeout(remaining, self.read_text()).await {
                Ok(Some(text)) => {
                    let value: serde_json::Value = serde_json::from_str(&text).unwrap();
                    assert_ne!(
                        value.get("type").and_then(|t| t.as_str()),
                        Some(unwanted),
                        "unexpectedly received `{unwanted}`"
                    );
                }
                _ => return,
            }
        }
    }

    async fn next_byte(&mut self) -> Option<u8> {
        let mut b = [0u8; 1];
        self.stream.read_exact(&mut b).await.ok().map(|_| b[0])
    }

    async fn fill(&mut self, buf: &mut [u8]) -> Option<()> {
        self.stream.read_exact(buf).await.ok().map(|_| ())
    }
}

pub mod helpers;
