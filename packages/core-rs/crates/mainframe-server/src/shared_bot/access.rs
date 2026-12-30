//! The worker's configuration and Cloud's answer to "may this ticket use
//! this bot now?". Anything other than a matching active grant denies.

use std::time::Duration;

use axum::http::{HeaderMap, header};
use reqwest::Url;
use serde::{Deserialize, Serialize};

use crate::routes::project_bot_skills::normalize;

const CHECK_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_ANSWER_BYTES: usize = 512 * 1024;
const MAX_TICKET: usize = 1024;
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

/// The bot definition Cloud holds for this worker.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CloudBot {
    pub id: String,
    pub project_id: String,
    pub worker_id: String,
    pub name: String,
    pub audience_revision: i64,
    pub instructions: String,
    pub adapter_id: String,
    #[serde(default)]
    pub model: Option<String>,
    /// Omitted only by grants issued before Cloud named a bot's skills.
    #[serde(default)]
    pub skills: Vec<String>,
    /// Its conversations stay readable and take no message.
    #[serde(default)]
    pub removed: bool,
}

/// One caller's checked access, valid for the request that carried it.
#[derive(Debug)]
pub(super) struct Access {
    pub membership_id: String,
    pub bot: CloudBot,
    pub project_instructions: String,
    pub knowledge: Vec<String>,
    pub project_id: String,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Denied {
    Unauthorized,
    Ended,
    Unavailable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckBody<'a> {
    project_id: &'a str,
    worker_id: &'a str,
    bot_id: &'a str,
    ticket: &'a str,
}

#[derive(Deserialize)]
struct Answer {
    data: Introspection,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Introspection {
    active: bool,
    membership_id: Option<String>,
    bot: Option<CloudBot>,
    project_instructions: Option<String>,
    project_knowledge: Option<Vec<String>>,
}

pub(super) struct Gate {
    config: SharedBotConfig,
    http: reqwest::Client,
}

impl Gate {
    pub(super) fn new(config: SharedBotConfig) -> Self {
        let http = reqwest::Client::builder()
            .timeout(CHECK_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap_or_default();
        Self { config, http }
    }

    /// Asks Cloud about the bearer ticket in `headers`.
    pub(super) async fn admit(&self, headers: &HeaderMap) -> Result<Access, Denied> {
        let ticket = headers
            .get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or(Denied::Unauthorized)?;
        self.check(ticket).await
    }

    async fn check(&self, ticket: &str) -> Result<Access, Denied> {
        if ticket.is_empty()
            || ticket.len() > MAX_TICKET
            || !ticket.bytes().all(|b| b.is_ascii_graphic())
        {
            return Err(Denied::Unauthorized);
        }
        let config = &self.config;
        let url = format!(
            "{}/v1/bot-access/check",
            config.cloud_url.as_str().trim_end_matches('/')
        );
        let body = CheckBody {
            project_id: &config.cloud_project_id,
            worker_id: &config.worker_id,
            bot_id: &config.bot_id,
            ticket,
        };
        let response = self
            .http
            .post(url)
            .json(&body)
            .send()
            .await
            .map_err(|error| {
                tracing::warn!(error = %error.without_url(), "bot access check failed");
                Denied::Unavailable
            })?;
        let status = response.status();
        if status.is_client_error() {
            return Err(Denied::Unauthorized);
        }
        if !status.is_success() || response.content_length().unwrap_or(0) > MAX_ANSWER_BYTES as u64
        {
            return Err(Denied::Unavailable);
        }
        let bytes = response.bytes().await.map_err(|_| Denied::Unavailable)?;
        if bytes.len() > MAX_ANSWER_BYTES {
            return Err(Denied::Unavailable);
        }
        let answer: Answer = serde_json::from_slice(&bytes).map_err(|_| Denied::Unavailable)?;
        self.granted(answer.data)
    }

    /// An active grant for exactly this bot, project and worker.
    fn granted(&self, found: Introspection) -> Result<Access, Denied> {
        if !found.active {
            return Err(Denied::Ended);
        }
        let config = &self.config;
        let membership_id = found.membership_id.filter(|id| !id.trim().is_empty());
        let bot = found
            .bot
            .filter(|bot| {
                bot.id == config.bot_id
                    && bot.project_id == config.cloud_project_id
                    && bot.worker_id == config.worker_id
                    && !bot.name.trim().is_empty()
                    && !bot.adapter_id.trim().is_empty()
            })
            .and_then(|mut bot| {
                bot.skills = normalize(std::mem::take(&mut bot.skills)).ok()?;
                Some(bot)
            });
        match (
            membership_id,
            bot,
            found.project_instructions,
            found.project_knowledge,
        ) {
            (Some(membership_id), Some(bot), Some(project_instructions), Some(knowledge)) => {
                Ok(Access {
                    membership_id,
                    bot,
                    project_instructions,
                    knowledge,
                    project_id: config.project_id.clone(),
                })
            }
            _ => {
                tracing::warn!("bot access check returned an unusable grant");
                Err(Denied::Unavailable)
            }
        }
    }
}
