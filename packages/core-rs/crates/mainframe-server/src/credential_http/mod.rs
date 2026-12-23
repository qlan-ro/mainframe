//! One HTTPS request with a stored credential. The value goes to the approved
//! host only, and comes back to the agent in no form.

use std::collections::BTreeMap;
use std::net::SocketAddr;

use mainframe_automations::credentials::SecretValue;
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::policy::CREDENTIAL_REQUEST_TIMEOUT;
use mainframe_orchestration::ports::{BoxFuture, CredentialAnswer};
use reqwest::header::{CONTENT_ENCODING, HeaderMap};
use reqwest::{Response, Url, redirect};

mod address;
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
        let redactor = Redactor::new(request.secrets(value.expose()));
        let mut builder = client(&to)?
            .request(request.method, to.url)
            .headers(request.headers)
            .header(carrier, sent);
        if let Some(body) = request.body {
            builder = builder.body(body);
        }
        let response = builder.send().await.map_err(|err| failure(&err))?;
        let (http_status, headers) = (
            response.status().as_u16(),
            shown_headers(response.headers(), &redactor),
        );
        let (body, body_truncated) = read_body(response, &redactor).await?;
        Ok(CredentialAnswer {
            http_status,
            headers,
            body,
            body_truncated,
        })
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
        let values: Vec<_> = headers
            .get_all(name)
            .iter()
            .map(|value| redactor.clean(&String::from_utf8_lossy(value.as_bytes())))
            .collect();
        let (name, value) = (redactor.clean(name.as_str()), values.join(", "));
        if let Some(rest) = left.checked_sub(name.len() + value.len()) {
            left = rest;
            shown.insert(name, value);
        }
    }
    shown
}

/// The start of the body, or `None` when it is no plain text: the value could
/// hide in a compressed or binary one.
async fn read_body(
    mut response: Response,
    redactor: &Redactor,
) -> Result<(Option<String>, bool), PortError> {
    let encoded = response
        .headers()
        .get(CONTENT_ENCODING)
        .is_some_and(|encoding| encoding != "identity");
    if encoded {
        return Ok((None, false));
    }
    let enough = BODY_BUDGET + redactor.longest();
    let (mut bytes, mut cut) = (Vec::new(), false);
    while let Some(chunk) = response.chunk().await.map_err(|err| failure(&err))? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > enough {
            bytes.truncate(enough);
            cut = true;
            break;
        }
    }
    let text = match std::str::from_utf8(&bytes) {
        Ok(text) => text,
        Err(err) if cut && err.error_len().is_none() => {
            std::str::from_utf8(&bytes[..err.valid_up_to()]).unwrap_or_default()
        }
        Err(_) => return Ok((None, false)),
    };
    if text.contains('\0') {
        return Ok((None, false));
    }
    let mut clean = redactor.clean(text);
    if cut {
        // The end may hold the first part of a value that was cut off.
        let keep = clean.len().saturating_sub(redactor.longest());
        clean.truncate(clean.floor_char_boundary(keep));
    }
    let whole = clean.len();
    clean.truncate(within_budget(&clean));
    let truncated = cut || clean.len() < whole;
    Ok((Some(clean), truncated))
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
pub(crate) mod test_support;
#[cfg(test)]
mod tests;
