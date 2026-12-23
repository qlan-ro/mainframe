//! An in-memory server, GitHub and ssh client for the service tests. It
//! models the worker script's replies so the real control logic runs.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::sync::watch;

use super::error::WorkerError;
use super::ports::{HttpFailure, Master, Ports, SshOutput};
use super::provider_fakes::ProviderHost;
use super::providers::SCRIPT as PROVIDER_SCRIPT;
use super::release::{release_api_url, sha256_hex, Arch, REPO};
use super::service::Service;
use super::session::ExitHook;
use super::store::{random_hex, Store};

pub const VERSION: &str = "2.4.0";
pub const ARCHIVE: &[u8] = b"official linux x64 tarball";
pub const DAEMON_PID: u32 = 4242;
pub const PAIRING_CODE: &str = "K7Q2ZP";

pub struct World {
    pub ssh_calls: Vec<Vec<String>>,
    pub uploads: Vec<Vec<u8>>,
    pub installed: bool,
    pub running_port: Option<u16>,
    pub running_release: String,
    pub busy_remote_ports: HashSet<u16>,
    pub busy_local_ports: HashSet<u16>,
    pub forwards: Vec<u16>,
    pub ssh_stderr: Option<String>,
    pub metadata: Vec<u8>,
    pub served_archive: Vec<u8>,
    pub health_pid: u32,
    pub health_version: String,
    pub strict_auth: bool,
    pub masters: Vec<watch::Sender<bool>>,
    pub providers: ProviderHost,
}

pub fn metadata_with(digest: Option<String>) -> Vec<u8> {
    let name = Arch::X64.asset_name();
    serde_json::json!({
        "tag_name": format!("v{VERSION}"),
        "assets": [{
            "name": name,
            "size": ARCHIVE.len(),
            "browser_download_url": format!("https://github.com/{REPO}/releases/download/v{VERSION}/{name}"),
            "digest": digest,
        }],
    })
    .to_string()
    .into_bytes()
}

impl Default for World {
    fn default() -> Self {
        Self {
            ssh_calls: Vec::new(),
            uploads: Vec::new(),
            installed: false,
            running_port: None,
            running_release: VERSION.into(),
            busy_remote_ports: HashSet::new(),
            busy_local_ports: HashSet::new(),
            forwards: Vec::new(),
            ssh_stderr: None,
            metadata: metadata_with(Some(format!("sha256:{}", sha256_hex(ARCHIVE)))),
            served_archive: ARCHIVE.to_vec(),
            health_pid: DAEMON_PID,
            health_version: VERSION.into(),
            strict_auth: true,
            masters: Vec::new(),
            providers: ProviderHost::default(),
        }
    }
}

impl World {
    fn script(&mut self, op: &[String], stdin: &[u8]) -> String {
        let op: Vec<&str> = op.iter().map(String::as_str).collect();
        if stdin == PROVIDER_SCRIPT.as_bytes() {
            return self.providers.reply(&op);
        }
        match op.as_slice() {
            ["prepare", _] => format!(
                "ok x64 {}",
                if self.installed {
                    "installed"
                } else {
                    "missing"
                }
            ),
            ["install", _, sha, _]
                if self.uploads.last().is_some_and(|up| sha256_hex(up) == *sha) =>
            {
                self.installed = true;
                "ok installed".into()
            }
            ["install", ..] => "fail digest-mismatch".into(),
            ["start", _, port] => self.start(port.parse().unwrap()),
            ["pair", pid] if *pid == DAEMON_PID.to_string() => format!("ok code {PAIRING_CODE}"),
            ["pair", _] => "fail listener-not-owned".into(),
            ["cat", ">", _] => {
                self.uploads.push(stdin.to_vec());
                String::new()
            }
            other => panic!("unexpected remote command {other:?}"),
        }
    }

    fn start(&mut self, port: u16) -> String {
        if let Some(running) = self.running_port {
            return format!("ok running {DAEMON_PID} {running} {}", self.running_release);
        }
        if self.busy_remote_ports.contains(&port) {
            return "fail port-busy".into();
        }
        self.running_port = Some(port);
        format!("ok started {DAEMON_PID} {port} {}", self.running_release)
    }

    fn control(&mut self, args: &[String]) -> bool {
        let Some(spec) = args.iter().position(|a| a == "-L").map(|i| &args[i + 1]) else {
            return true;
        };
        let local: u16 = spec.split(':').nth(1).unwrap().parse().unwrap();
        if self.busy_local_ports.contains(&local) {
            return false;
        }
        self.forwards.push(local);
        true
    }
}

#[derive(Clone, Default)]
pub struct FakePorts(pub Arc<Mutex<World>>);

impl FakePorts {
    pub fn world(&self) -> std::sync::MutexGuard<'_, World> {
        self.0.lock().unwrap()
    }
}

pub struct FakeMaster(watch::Receiver<bool>, watch::Sender<bool>);

impl Master for FakeMaster {
    fn pid(&self) -> Option<u32> {
        None
    }

    fn exited(&mut self) -> bool {
        *self.0.borrow()
    }

    async fn wait(&mut self) {
        let _ = self.0.wait_for(|dead| *dead).await;
    }

    async fn kill(&mut self) {
        let _ = self.1.send(true);
    }
}

impl Ports for FakePorts {
    type Master = FakeMaster;

    async fn fetch_public(&self, url: &str, _max: u64) -> Result<Vec<u8>, HttpFailure> {
        let world = self.world();
        if url == release_api_url(VERSION) {
            Ok(world.metadata.clone())
        } else if url.starts_with("https://github.com/") {
            Ok(world.served_archive.clone())
        } else {
            Err(HttpFailure::NotFound)
        }
    }

    async fn local_get(&self, url: &str) -> Result<Vec<u8>, HttpFailure> {
        let world = self.world();
        if !url.ends_with("/health") {
            return Err(HttpFailure::NotFound);
        }
        let mut body =
            serde_json::json!({ "pid": world.health_pid, "version": world.health_version });
        if world.strict_auth {
            body["strictAuth"] = true.into();
        }
        Ok(body.to_string().into_bytes())
    }

    async fn ssh(
        &self,
        args: Vec<String>,
        stdin: Vec<u8>,
        _timeout: Duration,
    ) -> Result<SshOutput, WorkerError> {
        let mut world = self.world();
        world.ssh_calls.push(args.clone());
        if let Some(stderr) = world.ssh_stderr.clone() {
            return Ok(SshOutput {
                success: false,
                stdout: String::new(),
                stderr,
            });
        }
        if args.iter().any(|a| a == "-O") {
            let success = world.control(&args);
            return Ok(SshOutput {
                success,
                ..SshOutput::default()
            });
        }
        let dash = args.iter().position(|a| a == "--").unwrap();
        let remote = &args[dash + 2..];
        let op = if remote.first().is_some_and(|a| a == "/bin/sh") {
            &remote[3..]
        } else {
            remote
        };
        let stdout = world.script(op, &stdin);
        let success = !stdout.starts_with("fail");
        Ok(SshOutput {
            success,
            stdout,
            stderr: String::new(),
        })
    }

    fn spawn_master(&self, _args: Vec<String>) -> Result<FakeMaster, WorkerError> {
        let (sender, receiver) = watch::channel(false);
        self.world().masters.push(sender.clone());
        Ok(FakeMaster(receiver, sender))
    }

    async fn pause(&self, _duration: Duration) {}
}

pub struct Harness {
    pub ports: FakePorts,
    pub service: Service<FakePorts>,
    pub dropped: Arc<Mutex<Vec<String>>>,
    dir: PathBuf,
}

impl Harness {
    pub fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("mfw-svc-{}", random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        let ports = FakePorts::default();
        let dropped = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&dropped);
        let on_exit: ExitHook = Arc::new(move |id: &str| sink.lock().unwrap().push(id.to_string()));
        let store = Store::new(dir.join("personal-workers.json"));
        let service = Service::new(ports.clone(), store, VERSION.into(), dir.clone(), on_exit);
        Self {
            ports,
            service,
            dropped,
            dir,
        }
    }

    /// Remote operations in call order, e.g. `prepare`, `upload`, `start`.
    pub fn remote_ops(&self) -> Vec<String> {
        self.ports
            .world()
            .ssh_calls
            .iter()
            .map(|args| {
                let dash = args.iter().position(|a| a == "--").unwrap();
                match args.get(dash + 2).map(String::as_str) {
                    Some("/bin/sh") => args[dash + 5].clone(),
                    Some("cat") => "upload".into(),
                    _ => args[args.iter().position(|a| a == "-O").unwrap() + 1].clone(),
                }
            })
            .collect()
    }
}

impl Drop for Harness {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}
