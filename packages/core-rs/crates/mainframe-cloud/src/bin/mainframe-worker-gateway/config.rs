use std::time::Duration;

use reqwest::Url;

const RECHECK: Duration = Duration::from_secs(15);
const MAX_ID: usize = 128;

#[derive(Clone, Debug)]
pub(crate) struct Config {
    pub(crate) project: String,
    pub(crate) worker: String,
    pub(crate) workspace: String,
    pub(crate) check_url: Url,
    pub(crate) daemon_port: u16,
    pub(crate) gateway_port: u16,
    pub(crate) recheck: Duration,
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

fn check_url(lookup: &impl Fn(&str) -> Option<String>) -> Result<Url, ConfigError> {
    const NAME: &str = "MAINFRAME_CLOUD_URL";
    let mut base = lookup(NAME)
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
        .ok_or(ConfigError(NAME))?;
    if !base.path().ends_with('/') {
        let path = format!("{}/", base.path());
        base.set_path(&path);
    }
    base.join("v1/worker-access/check")
        .map_err(|_| ConfigError(NAME))
}

impl Config {
    pub(crate) fn parse(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let daemon_port = port(&lookup, "MAINFRAME_WORKER_DAEMON_PORT")?;
        let gateway_port = port(&lookup, "MAINFRAME_GATEWAY_PORT")?;
        if daemon_port == gateway_port {
            return Err(ConfigError("MAINFRAME_GATEWAY_PORT"));
        }
        Ok(Self {
            project: id(&lookup, "MAINFRAME_WORKER_PROJECT_ID")?,
            worker: id(&lookup, "MAINFRAME_WORKER_ID")?,
            workspace: id(&lookup, "MAINFRAME_WORKSPACE_ID")?,
            check_url: check_url(&lookup)?,
            daemon_port,
            gateway_port,
            recheck: RECHECK,
        })
    }
}
