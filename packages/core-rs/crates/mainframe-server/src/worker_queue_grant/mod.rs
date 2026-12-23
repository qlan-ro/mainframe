//! A project-workspace worker asks Cloud whether its workspace grant still
//! holds before Mainframe queues or releases a prompt (D22).

use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_api::BoxFuture;
use mainframe_chat::chat_manager::{QueueGrant, QueueGrantPort};
use reqwest::Url;
use serde::{Deserialize, Serialize};

mod credential;

const CHECK_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_ANSWER_BYTES: usize = 16 * 1024;
const MAX_ID: usize = 128;
const QUEUE_URL: &str = "MAINFRAME_QUEUE_CLOUD_URL";
/// Set on a worker outside the private network; the gateway fills the file.
const CREDENTIAL_FILE: &str = "MAINFRAME_QUEUE_CREDENTIAL_FILE";
const WORKSPACE: &str = "MAINFRAME_WORKSPACE_ID";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueueGrantConfig {
    project_id: String,
    worker_id: String,
    workspace_id: String,
    queue_url: Url,
    credential_file: Option<PathBuf>,
}

impl QueueGrantConfig {
    pub fn from_vars(get: impl Fn(&str) -> Option<String>) -> Result<Option<Self>, &'static str> {
        let shared = get("MAINFRAME_SHARED_BOT_ID").is_some()
            || get("MAINFRAME_SHARED_PROJECT_ID").is_some();
        if get(WORKSPACE).is_none() && get(QUEUE_URL).is_none() {
            if shared
                || (get("MAINFRAME_WORKER_PROJECT_ID").is_none()
                    && get("MAINFRAME_WORKER_ID").is_none())
            {
                return Ok(None);
            }
            return Err(WORKSPACE);
        }
        if shared {
            return Err("MAINFRAME_SHARED_BOT_ID");
        }
        let credential_file = get(CREDENTIAL_FILE).map(PathBuf::from);
        let route = match credential_file {
            Some(_) => "v1/workspace-queue",
            None => "v1/worker-access/queue",
        };
        Ok(Some(Self {
            workspace_id: id(&get, WORKSPACE)?,
            project_id: id(&get, "MAINFRAME_WORKER_PROJECT_ID")?,
            worker_id: id(&get, "MAINFRAME_WORKER_ID")?,
            queue_url: queue_url(&get, route)?,
            credential_file,
        }))
    }
}

fn id(get: &impl Fn(&str) -> Option<String>, name: &'static str) -> Result<String, &'static str> {
    get(name)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= MAX_ID
                && value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
        .ok_or(name)
}

/// HTTPS, or plain HTTP to a literal loopback address for a local test service.
fn queue_url(get: &impl Fn(&str) -> Option<String>, route: &str) -> Result<Url, &'static str> {
    let mut base = get(QUEUE_URL)
        .and_then(|value| Url::parse(&value).ok())
        .filter(|url| {
            let loopback = url
                .host_str()
                .map(|host| host.trim_start_matches('[').trim_end_matches(']'))
                .and_then(|host| host.parse::<IpAddr>().ok())
                .is_some_and(|ip| ip.is_loopback());
            (url.scheme() == "https" || (url.scheme() == "http" && loopback))
                && url.host().is_some()
                && url.username().is_empty()
                && url.password().is_none()
                && url.query().is_none()
                && url.fragment().is_none()
        })
        .ok_or(QUEUE_URL)?;
    if !base.path().ends_with('/') {
        let path = format!("{}/", base.path());
        base.set_path(&path);
    }
    base.join(route).map_err(|_| QUEUE_URL)
}

/// The guard for this daemon: `None` off a project workspace. An invalid
/// configuration still installs one, which never confirms a grant.
#[must_use]
pub fn from_env() -> Option<Arc<dyn QueueGrantPort>> {
    match QueueGrantConfig::from_vars(|name| std::env::var(name).ok()) {
        Ok(None) => None,
        Ok(Some(config)) => Some(Arc::new(CloudQueueGrant::new(Some(config)))),
        Err(name) => {
            tracing::error!(
                variable = name,
                "project workspace queue guard is misconfigured"
            );
            Some(Arc::new(CloudQueueGrant::new(None)))
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Request<'a> {
    project_id: &'a str,
    worker_id: &'a str,
    workspace_id: &'a str,
}

#[derive(Deserialize)]
struct Envelope {
    data: Status,
}

#[derive(Deserialize)]
struct Status {
    active: bool,
    epoch: Option<u64>,
}

pub struct CloudQueueGrant {
    config: Option<QueueGrantConfig>,
    http: reqwest::Client,
}

impl CloudQueueGrant {
    #[must_use]
    pub fn new(config: Option<QueueGrantConfig>) -> Self {
        let http = reqwest::Client::builder()
            .timeout(CHECK_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap_or_default();
        Self { config, http }
    }

    async fn ask(&self) -> QueueGrant {
        let Some(config) = &self.config else {
            return QueueGrant::Unavailable;
        };
        let body = Request {
            project_id: &config.project_id,
            worker_id: &config.worker_id,
            workspace_id: &config.workspace_id,
        };
        let mut request = self.http.post(config.queue_url.clone()).json(&body);
        let mut credential = None;
        if let Some(file) = &config.credential_file {
            let Some(found) = credential::read(file).await else {
                return QueueGrant::Unavailable;
            };
            request = request.bearer_auth(&found);
            credential = Some((file, found));
        }
        let Ok(response) = request.send().await else {
            return QueueGrant::Unavailable;
        };
        if response.status() == reqwest::StatusCode::UNAUTHORIZED
            && let Some((file, refused)) = credential
        {
            credential::forget(file, refused).await;
        }
        if response.status() != reqwest::StatusCode::OK
            || response.content_length().unwrap_or(0) > MAX_ANSWER_BYTES as u64
        {
            return QueueGrant::Unavailable;
        }
        let Ok(bytes) = response.bytes().await else {
            return QueueGrant::Unavailable;
        };
        if bytes.len() > MAX_ANSWER_BYTES {
            return QueueGrant::Unavailable;
        }
        match serde_json::from_slice::<Envelope>(&bytes).map(|answer| answer.data) {
            Ok(Status { active: false, .. }) => QueueGrant::Ended,
            Ok(Status {
                active: true,
                epoch: Some(epoch),
            }) => QueueGrant::Active { epoch },
            _ => QueueGrant::Unavailable,
        }
    }
}

impl QueueGrantPort for CloudQueueGrant {
    fn check(&self) -> BoxFuture<'_, QueueGrant> {
        Box::pin(self.ask())
    }
}

#[cfg(test)]
mod tests;
