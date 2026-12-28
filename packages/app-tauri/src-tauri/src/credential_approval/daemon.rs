//! The daemon a request belongs to, called from native code. The worker refuses
//! a registration and an approval that carry an `Origin`; nothing here sends one.

use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use url::Url;
use zeroize::Zeroizing;

use super::failure::Failure;
use super::secret::Secret;
use super::wire::{Request, Rules, Status};

/// A keychain prompt on the worker can hold an approval for a few seconds.
const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_ANSWER_BYTES: u64 = 1024 * 1024;

pub struct Approval<'a> {
    pub every_session: bool,
    pub key_id: String,
    pub signature: String,
    pub value: Option<&'a Secret>,
}

pub trait Daemon: Send + Sync {
    fn status(&self) -> Result<Status, Failure>;
    fn register_key(&self, public_key: &str) -> Result<Status, Failure>;
    fn request(&self, id: &str) -> Result<Request, Failure>;
    fn rules(&self) -> Result<Vec<Rules>, Failure>;
    /// Chosen by an agent or a person elsewhere, and not part of the request.
    fn chat_title(&self, chat_id: &str) -> Option<String>;
    fn approve(&self, id: &str, approval: Approval<'_>) -> Result<(), Failure>;
    fn decline(&self, id: &str) -> Result<(), Failure>;
}

pub enum Auth {
    /// This computer's daemon trusts local callers. Only registering a key
    /// needs the app token.
    AppToken(Zeroizing<String>),
    /// A paired worker knows this Mac by its device token on every call.
    Device(Zeroizing<String>),
}

pub struct HttpDaemon {
    base: Url,
    auth: Auth,
    agent: ureq::Agent,
}

#[derive(Deserialize)]
struct Answer<T> {
    data: Option<T>,
}

#[derive(Deserialize)]
struct Refusal {
    code: Option<String>,
}

#[derive(Deserialize)]
struct Chat {
    title: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ApprovalBody<'a> {
    every_session: bool,
    key_id: &'a str,
    signature: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<&'a str>,
}

impl HttpDaemon {
    /// Refuses an address that would send a token or a value in the clear.
    /// Plain HTTP is for this computer only, where an SSH forward ends too.
    pub fn new(base: Url, auth: Auth) -> Result<Self, Failure> {
        let here = matches!(base.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        if base.scheme() != "https" && !(base.scheme() == "http" && here) {
            return Err(Failure::Insecure);
        }
        let mut config = ureq::Agent::config_builder()
            .max_redirects(0)
            .max_redirects_will_error(false)
            .http_status_as_error(false)
            .timeout_global(Some(TIMEOUT));
        if here {
            // A proxy from the environment would see the token.
            config = config.proxy(None);
        }
        Ok(Self {
            base,
            auth,
            agent: config.build().new_agent(),
        })
    }

    fn url(&self, path: &[&str]) -> Result<String, Failure> {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .map_err(|()| Failure::Unreachable)?
            .pop_if_empty()
            .extend(["api"])
            .extend(path);
        Ok(url.into())
    }

    fn bearer(&self, for_key: bool) -> Option<Zeroizing<String>> {
        let token = match &self.auth {
            Auth::AppToken(token) => for_key.then_some(token)?,
            Auth::Device(token) => token,
        };
        Some(Zeroizing::new(format!("Bearer {}", token.as_str())))
    }

    fn get<T: DeserializeOwned>(&self, path: &[&str]) -> Result<T, Failure> {
        let mut request = self.agent.get(self.url(path)?);
        if let Some(bearer) = self.bearer(false) {
            request = request.header("Authorization", bearer.as_str());
        }
        read(request.call())?.ok_or(Failure::Unreachable)
    }

    fn post<T: DeserializeOwned>(
        &self,
        path: &[&str],
        body: &impl Serialize,
        for_key: bool,
    ) -> Result<Option<T>, Failure> {
        let body = Zeroizing::new(serde_json::to_vec(body).map_err(|_| Failure::Unreachable)?);
        let mut request = self
            .agent
            .post(self.url(path)?)
            .header("Content-Type", "application/json");
        if let Some(bearer) = self.bearer(for_key) {
            request = request.header("Authorization", bearer.as_str());
        }
        read(request.send(body.as_slice()))
    }
}

fn read<T: DeserializeOwned>(
    answer: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
) -> Result<Option<T>, Failure> {
    let mut answer = answer.map_err(|error| {
        tracing::warn!(%error, "credential request to the worker failed");
        Failure::Unreachable
    })?;
    let status = answer.status();
    let body = answer
        .body_mut()
        .with_config()
        .limit(MAX_ANSWER_BYTES)
        .read_to_vec()
        .map_err(|_| Failure::Unreachable)?;
    if status.is_success() {
        let answer: Answer<T> = serde_json::from_slice(&body).map_err(|error| {
            tracing::warn!(%error, "unexpected credential answer from the worker");
            Failure::NotShowable
        })?;
        return Ok(answer.data);
    }
    let code = serde_json::from_slice::<Refusal>(&body)
        .ok()
        .and_then(|refusal| refusal.code)
        .filter(|code| code.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'));
    Err(match (code, status.as_u16()) {
        (Some(code), _) => Failure::Refused(code),
        (None, 404) => Failure::NotOffered,
        (None, 401) => Failure::NotPaired,
        (None, _) => Failure::Unreachable,
    })
}

impl Daemon for HttpDaemon {
    fn status(&self) -> Result<Status, Failure> {
        self.get(&["credentials", "status"])
    }

    fn register_key(&self, public_key: &str) -> Result<Status, Failure> {
        let body = serde_json::json!({ "publicKey": public_key });
        self.post(&["credentials", "key"], &body, true)?
            .ok_or(Failure::Unreachable)
    }

    fn request(&self, id: &str) -> Result<Request, Failure> {
        self.get(&["credentials", "requests", id])
    }

    fn rules(&self) -> Result<Vec<Rules>, Failure> {
        self.get(&["credentials"])
    }

    fn chat_title(&self, chat_id: &str) -> Option<String> {
        self.get::<Chat>(&["chats", chat_id]).ok()?.title
    }

    fn approve(&self, id: &str, approval: Approval<'_>) -> Result<(), Failure> {
        let body = ApprovalBody {
            every_session: approval.every_session,
            key_id: &approval.key_id,
            signature: &approval.signature,
            value: approval.value.map(Secret::expose),
        };
        self.post::<serde::de::IgnoredAny>(
            &["credentials", "requests", id, "approve"],
            &body,
            false,
        )
        .map(|_| ())
    }

    fn decline(&self, id: &str) -> Result<(), Failure> {
        let mut request = self
            .agent
            .delete(self.url(&["credentials", "requests", id])?);
        if let Some(bearer) = self.bearer(false) {
            request = request.header("Authorization", bearer.as_str());
        }
        read::<serde::de::IgnoredAny>(request.call()).map(|_| ())
    }
}
