//! One HTTPS request with a stored credential. The value goes to the approved
//! host only, and comes back to the agent in no form.

use std::collections::BTreeMap;
use std::net::SocketAddr;

use mainframe_automations::credentials::SecretValue;
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::policy::CREDENTIAL_REQUEST_TIMEOUT;
use mainframe_orchestration::ports::{BoxFuture, CredentialAnswer};
use reqwest::header::{CONTENT_ENCODING, HeaderMap, HeaderValue};
use reqwest::{Response, Url, redirect};

mod address;
mod layers;
mod needle;
mod outgoing;
mod readings;
mod redact;

pub(crate) use outgoing::Outgoing;
use redact::Redactor;

const USER_AGENT: &str = "mainframe";
const CONNECT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
/// Room for the body in a tool result, counted as JSON writes it.
const BODY_BUDGET: usize = 14_000;
const HEADERS_BUDGET: usize = 3_000;
/// Stands for a header or body the value cannot be cut out of.
const WITHHELD: &str = "[left out: the credential may be in here, encoded more than once]";

/// Where a request connects to.
struct Destination {
    url: Url,
    addresses: Vec<SocketAddr>,
}

type Locate = Box<dyn Fn(Url) -> BoxFuture<'static, Result<Destination, PortError>> + Send + Sync>;

pub(crate) struct Outbound {
    locate: Locate,
}

impl Default for Outbound {
    fn default() -> Self {
        let locate = |url: Url| -> BoxFuture<'static, _> {
            Box::pin(async move {
                let addresses = address::locate(&url).await?;
                Ok(Destination { url, addresses })
            })
        };
        Self {
            locate: Box::new(locate),
        }
    }
}

fn failed(message: impl Into<String>) -> PortError {
    PortError::Public(ToolError::new(ErrorCode::RequestFailed, message))
}

/// Never the error's own text: it names the full address, and what a server
/// made of it.
fn failure(err: &reqwest::Error) -> PortError {
    if err.is_connect() {
        failed("No secure connection to the server could be made.")
    } else {
        failed("The request failed before the whole answer arrived.")
    }
}

/// Goes straight to `to`. A proxy would look the host up again by itself.
fn client(to: &Destination) -> Result<reqwest::Client, PortError> {
    let host = to.url.host_str().unwrap_or_default();
    mainframe_runtime::http::builder()
        .user_agent(USER_AGENT)
        .redirect(redirect::Policy::none())
        .no_proxy()
        .resolve_to_addrs(host, &to.addresses)
        .connect_timeout(CONNECT_TIMEOUT)
        .build()
        .map_err(|err| PortError::Internal(format!("credential request client: {err}")))
}

impl Outbound {
    /// The limit covers looking up the host too: an agent that gave up waiting
    /// must not find out later that the request went out after all.
    pub(crate) async fn send(
        &self,
        request: Outgoing,
        value: SecretValue,
    ) -> Result<CredentialAnswer, PortError> {
        let sent = self.send_now(request, value);
        let sent = tokio::time::timeout(CREDENTIAL_REQUEST_TIMEOUT, sent).await;
        sent.unwrap_or_else(|_| {
            Err(failed(format!(
                "The server did not answer within {} seconds.",
                CREDENTIAL_REQUEST_TIMEOUT.as_secs()
            )))
        })
    }

    async fn send_now(
        &self,
        request: Outgoing,
        value: SecretValue,
    ) -> Result<CredentialAnswer, PortError> {
        let to = (self.locate)(request.url.clone()).await?;
        let (carrier, sent) = request.credential_header(&value)?;
        let (secrets, token) = request.secrets(&value);
        let redactor = Redactor::new(
            secrets.iter().map(SecretValue::expose),
            token.as_ref().map(SecretValue::expose),
        );
        let mut builder = client(&to)?
            .request(request.method, to.url)
            .headers(request.headers)
            .header(carrier, sent);
        if let Some(body) = request.body {
            builder = builder.body(body);
        }
        let response = builder.send().await.map_err(|err| failure(&err))?;
        let http_status = response.status().as_u16();
        let headers = response.headers().clone();
        let text = read_body(response, BODY_BUDGET + redactor.longest()).await?;
        // A long value makes this slow, so it keeps off the threads that
        // serve everything else.
        tokio::task::spawn_blocking(move || {
            let shown = text.map(|(text, cut)| shown_body(&text, cut, &redactor));
            let (body, body_truncated) = shown.unzip();
            CredentialAnswer {
                http_status,
                headers: shown_headers(&headers, &redactor),
                body,
                body_truncated: body_truncated.unwrap_or_default(),
            }
        })
        .await
        .map_err(|err| PortError::Internal(format!("credential answer: {err}")))
    }
}

/// Cookies stay out: one the server sets for this credential is as good as it.
fn shown_headers(headers: &HeaderMap, redactor: &Redactor) -> BTreeMap<String, String> {
    let mut left = HEADERS_BUDGET;
    let mut shown = BTreeMap::new();
    for name in headers.keys() {
        if ["set-cookie", "set-cookie2"].contains(&name.as_str()) {
            continue;
        }
        let values = || headers.get_all(name).iter();
        let length: usize = values().map(HeaderValue::len).sum();
        if length > left + redactor.longest() {
            continue;
        }
        let Some(name) = redactor.shown(name.as_str()) else {
            continue;
        };
        let values: Vec<_> = values().map(|value| shown_value(value, redactor)).collect();
        let value = values.join(", ");
        if let Some(rest) = left.checked_sub(name.len() + value.len()) {
            left = rest;
            shown.insert(name, value);
        }
    }
    shown
}

/// One that is no UTF-8 can be the value in another character set.
fn shown_value(value: &HeaderValue, redactor: &Redactor) -> String {
    let text = std::str::from_utf8(value.as_bytes()).ok();
    text.and_then(|text| redactor.shown(text))
        .unwrap_or_else(|| WITHHELD.to_string())
}

/// The first `enough` bytes of the body and whether there are more, or `None`
/// when it is no plain text: the value could hide in a compressed or binary
/// one.
async fn read_body(
    mut response: Response,
    enough: usize,
) -> Result<Option<(String, bool)>, PortError> {
    let encoded = response
        .headers()
        .get(CONTENT_ENCODING)
        .is_some_and(|encoding| encoding != "identity");
    if encoded {
        return Ok(None);
    }
    let (mut bytes, mut cut) = (Vec::new(), false);
    while let Some(chunk) = response.chunk().await.map_err(|err| failure(&err))? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > enough {
            bytes.truncate(enough);
            cut = true;
            break;
        }
    }
    if let Err(err) = std::str::from_utf8(&bytes)
        && cut
        && err.error_len().is_none()
    {
        bytes.truncate(err.valid_up_to());
    }
    let text = String::from_utf8(bytes).ok();
    Ok(text
        .filter(|text| !text.contains('\0'))
        .map(|text| (text, cut)))
}

/// What an agent gets of `text`, and whether that is not all of it.
fn shown_body(text: &str, cut: bool, redactor: &Redactor) -> (String, bool) {
    let Some(mut clean) = redactor.shown(text) else {
        return (WITHHELD.to_string(), cut);
    };
    if cut {
        // The end may hold the first part of a value that was cut off.
        let keep = clean.len().saturating_sub(redactor.longest());
        clean.truncate(clean.floor_char_boundary(keep));
    }
    let whole = clean.len();
    clean.truncate(within_budget(&clean));
    let truncated = cut || clean.len() < whole;
    (clean, truncated)
}

/// Where `text` has to end to fit [`BODY_BUDGET`] inside a JSON string.
fn within_budget(text: &str) -> usize {
    let mut used = 0;
    for (at, c) in text.char_indices() {
        used += match c {
            '"' | '\\' | '\n' | '\r' | '\t' => 2,
            c if c.is_control() => 6,
            c => c.len_utf8(),
        };
        if used > BODY_BUDGET {
            return at;
        }
    }
    text.len()
}

#[cfg(test)]
mod echo_tests;
#[cfg(test)]
pub(crate) mod test_support;
#[cfg(test)]
mod tests;
