//! Which bot this worker runs, from its environment.

use reqwest::Url;

const VARS: [&str; 5] = [
    "MAINFRAME_SHARED_BOT_ID",
    "MAINFRAME_WORKER_PROJECT_ID",
    "MAINFRAME_WORKER_ID",
    "MAINFRAME_CLOUD_URL",
    "MAINFRAME_SHARED_PROJECT_ID",
];

/// Why the shared bot configuration was refused.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct ConfigError(String);

/// Which bot this daemon runs, for which Cloud project and worker, and the
/// local project its conversations live in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedBotConfig {
    pub bot_id: String,
    pub cloud_project_id: String,
    pub worker_id: String,
    pub cloud_url: Url,
    pub project_id: String,
}

impl SharedBotConfig {
    /// The configuration from the environment; `None`, logged, when it is
    /// incomplete or invalid, so the routes stay off.
    #[must_use]
    pub fn from_env() -> Option<Self> {
        Self::from_vars(|name| std::env::var(name).ok()).unwrap_or_else(|error| {
            tracing::error!(%error, "shared bot routes are off");
            None
        })
    }

    pub fn from_vars(get: impl Fn(&str) -> Option<String>) -> Result<Option<Self>, ConfigError> {
        if get("MAINFRAME_SHARED_BOT_ID").is_none() && get("MAINFRAME_SHARED_PROJECT_ID").is_none()
        {
            return Ok(None);
        }
        if get("MAINFRAME_WORKSPACE_ID").is_some() || get("MAINFRAME_QUEUE_CLOUD_URL").is_some() {
            return Err(ConfigError(
                "A private workspace cannot host a shared bot.".into(),
            ));
        }
        let mut values = Vec::with_capacity(VARS.len());
        for name in VARS {
            let value = get(name).filter(|v| !v.trim().is_empty());
            values.push(value.ok_or_else(|| ConfigError(format!("{name} is not set")))?);
        }
        let [bot_id, cloud_project_id, worker_id, url, project_id] =
            <[String; 5]>::try_from(values)
                .map_err(|_| ConfigError("incomplete configuration".to_owned()))?;
        Ok(Some(Self {
            bot_id,
            cloud_project_id,
            worker_id,
            cloud_url: cloud_url(&url).map_err(ConfigError)?,
            project_id,
        }))
    }
}

/// HTTPS, or plain HTTP to this machine for a local test service.
fn cloud_url(text: &str) -> Result<Url, String> {
    let url = Url::parse(text).map_err(|_| "MAINFRAME_CLOUD_URL is not a URL".to_owned())?;
    let loopback = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    match url.scheme() {
        "https" => Ok(url),
        "http" if loopback => Ok(url),
        _ => Err("MAINFRAME_CLOUD_URL must use https".to_owned()),
    }
}
