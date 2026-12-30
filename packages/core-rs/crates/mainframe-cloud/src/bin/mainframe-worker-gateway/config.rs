use std::path::{Path, PathBuf};
use std::time::Duration;

use mainframe_runtime::auth::gateway_key::{GATEWAY_KEY_FILE_ENV, GATEWAY_SOCKET_ENV, GatewayKey};
use reqwest::Url;

const RECHECK: Duration = Duration::from_secs(15);
const ENROLL_RETRY: Duration = Duration::from_secs(30);
const MAX_ID: usize = 128;

#[derive(Clone, Debug)]
pub(crate) struct Config {
    pub(crate) project: String,
    pub(crate) worker: String,
    pub(crate) workspace: String,
    pub(crate) check_url: Url,
    pub(crate) stream_url: Url,
    pub(crate) enroll_url: Url,
    /// Where the daemon looks for its queue credential, on a worker that needs one.
    pub(crate) queue_credential: Option<PathBuf>,
    pub(crate) daemon_key: GatewayKey,
    pub(crate) daemon_socket: PathBuf,
    /// The only login whose process may answer there: the gateway's own.
    pub(crate) daemon_uid: u32,
    pub(crate) gateway_port: u16,
    pub(crate) recheck: Duration,
    pub(crate) enroll_retry: Duration,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ConfigError(pub(crate) &'static str);

impl std::fmt::Display for ConfigError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} is missing or invalid", self.0)
    }
}

impl std::error::Error for ConfigError {}

fn id(lookup: &impl Fn(&str) -> Option<String>, name: &'static str) -> Result<String, ConfigError> {
    let value = lookup(name).ok_or(ConfigError(name))?;
    let valid = !value.is_empty()
        && value.len() <= MAX_ID
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    valid.then_some(value).ok_or(ConfigError(name))
}

fn port(lookup: &impl Fn(&str) -> Option<String>, name: &'static str) -> Result<u16, ConfigError> {
    lookup(name)
        .and_then(|value| value.parse::<u16>().ok())
        .filter(|port| *port != 0)
        .ok_or(ConfigError(name))
}

const CLOUD_URL: &str = "MAINFRAME_CLOUD_URL";

fn cloud_url(lookup: &impl Fn(&str) -> Option<String>) -> Result<Url, ConfigError> {
    let mut base = lookup(CLOUD_URL)
        .and_then(|value| Url::parse(&value).ok())
        .filter(|url| {
            let loopback = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
            (url.scheme() == "https" || (url.scheme() == "http" && loopback))
                && url.host().is_some()
                && url.username().is_empty()
                && url.password().is_none()
                && url.query().is_none()
                && url.fragment().is_none()
        })
        .ok_or(ConfigError(CLOUD_URL))?;
    if !base.path().ends_with('/') {
        let path = format!("{}/", base.path());
        base.set_path(&path);
    }
    Ok(base)
}

fn daemon_key(lookup: &impl Fn(&str) -> Option<String>) -> Result<GatewayKey, ConfigError> {
    lookup(GATEWAY_KEY_FILE_ENV)
        .and_then(|path| GatewayKey::load(Path::new(&path)).ok())
        .ok_or(ConfigError(GATEWAY_KEY_FILE_ENV))
}

fn daemon_socket(lookup: &impl Fn(&str) -> Option<String>) -> Result<PathBuf, ConfigError> {
    lookup(GATEWAY_SOCKET_ENV)
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .ok_or(ConfigError(GATEWAY_SOCKET_ENV))
}

impl Config {
    pub(crate) fn parse(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let gateway_port = port(&lookup, "MAINFRAME_GATEWAY_PORT")?;
        let cloud = cloud_url(&lookup)?;
        let endpoint = |path| cloud.join(path).map_err(|_| ConfigError(CLOUD_URL));
        Ok(Self {
            project: id(&lookup, "MAINFRAME_WORKER_PROJECT_ID")?,
            worker: id(&lookup, "MAINFRAME_WORKER_ID")?,
            workspace: id(&lookup, "MAINFRAME_WORKSPACE_ID")?,
            check_url: endpoint("v1/worker-access/check")?,
            stream_url: endpoint("v1/worker-access/stream")?,
            enroll_url: endpoint("v1/workspace-queue/credential")?,
            queue_credential: lookup("MAINFRAME_QUEUE_CREDENTIAL_FILE").map(PathBuf::from),
            daemon_key: daemon_key(&lookup)?,
            daemon_socket: daemon_socket(&lookup)?,
            daemon_uid: rustix::process::geteuid().as_raw(),
            gateway_port,
            recheck: RECHECK,
            enroll_retry: ENROLL_RETRY,
        })
    }
}
