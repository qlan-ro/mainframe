//! Cloud's answer to "may this ticket use
//! this bot now?". Anything other than a matching active grant denies.

use std::time::Duration;

use axum::http::{HeaderMap, header};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::config::SharedBotConfig;
use super::ended::Receipts;
use crate::routes::project_bot_skills::normalize;

const CHECK_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_ANSWER_BYTES: usize = 512 * 1024;
const MAX_TICKET: usize = 1024;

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
    pub project_owner: bool,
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
struct Question<'a> {
    project_id: &'a str,
    worker_id: &'a str,
    bot_id: &'a str,
    #[serde(flatten)]
    about: About<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum About<'a> {
    Ticket(&'a str),
    Receipt(&'a str),
}

#[derive(Deserialize)]
struct Answer<T> {
    data: T,
}

/// What Cloud says about a member whose work runs here.
#[derive(Clone, Copy, Deserialize)]
pub(super) struct Standing {
    pub active: bool,
    /// The bot was removed: its conversations stay readable and no turn may start.
    pub removed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Introspection {
    active: bool,
    membership_id: Option<String>,
    /// An older Cloud sends neither this nor a receipt.
    #[serde(default)]
    project_owner: bool,
    receipt: Option<String>,
    bot: Option<CloudBot>,
    project_instructions: Option<String>,
    project_knowledge: Option<Vec<String>>,
}

pub(super) struct Gate {
    config: SharedBotConfig,
    http: reqwest::Client,
    receipts: Receipts,
}

impl Gate {
    pub(super) fn new(config: SharedBotConfig) -> Self {
        let http = reqwest::Client::builder()
            .timeout(CHECK_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap_or_default();
        let receipts = Receipts::default();
        Self {
            config,
            http,
            receipts,
        }
    }

    pub(super) fn bot_id(&self) -> &str {
        &self.config.bot_id
    }

    /// `None` without a clear answer from Cloud.
    pub(super) async fn standing(&self, membership_id: &str) -> Option<Standing> {
        let receipt = self.receipts.of(membership_id)?;
        self.ask("standing", About::Receipt(&receipt)).await.ok()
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
        let found = self.ask("check", About::Ticket(ticket)).await?;
        self.granted(found)
    }

    async fn ask<T: DeserializeOwned>(&self, route: &str, about: About<'_>) -> Result<T, Denied> {
        let config = &self.config;
        let url = format!(
            "{}/v1/bot-access/{route}",
            config.cloud_url.as_str().trim_end_matches('/')
        );
        let body = Question {
            project_id: &config.cloud_project_id,
            worker_id: &config.worker_id,
            bot_id: &config.bot_id,
            about,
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
        let answer: Answer<T> = serde_json::from_slice(&bytes).map_err(|_| Denied::Unavailable)?;
        Ok(answer.data)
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
                self.receipts.keep(&membership_id, found.receipt);
                Ok(Access {
                    membership_id,
                    project_owner: found.project_owner,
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
