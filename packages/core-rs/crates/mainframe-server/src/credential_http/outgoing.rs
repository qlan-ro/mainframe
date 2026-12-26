//! What an agent asked to send, checked before anybody has to approve it.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_automations::credentials::SecretValue;
use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{CredentialAuth, CredentialCall};
use reqwest::header::{AUTHORIZATION, HeaderMap, HeaderName, HeaderValue};
use reqwest::{Method, Url};

use super::address;

/// Headers an agent cannot set. The first group belongs to the connection.
/// The second would return the value in pieces or compressed, where it is not
/// recognized. The third turns a read into a write.
const RESERVED: [&str; 18] = [
    "host",
    "connection",
    "proxy-connection",
    "keep-alive",
    "content-length",
    "transfer-encoding",
    "te",
    "trailer",
    "upgrade",
    "expect",
    "range",
    "if-range",
    "accept-encoding",
    "x-http-method-override",
    "x-http-method",
    "x-method-override",
    "authorization",
    "proxy-authorization",
];

pub(crate) struct Outgoing {
    pub(crate) url: Url,
    pub(crate) target: String,
    pub(crate) method: Method,
    pub(super) headers: HeaderMap,
    pub(super) body: Option<String>,
    auth: CredentialAuth,
    carrier: HeaderName,
}

fn refuse(message: impl Into<String>) -> PortError {
    PortError::Public(ToolError::invalid(message))
}

fn header_name(raw: &str) -> Result<HeaderName, PortError> {
    HeaderName::from_bytes(raw.as_bytes()).map_err(|_| refuse("A header name is not valid."))
}

/// The header that carries the value.
fn carrier(auth: &CredentialAuth) -> Result<HeaderName, PortError> {
    let CredentialAuth::Header { name, .. } = auth else {
        return Ok(AUTHORIZATION);
    };
    let name = header_name(name)?;
    if name != AUTHORIZATION && RESERVED.contains(&name.as_str()) {
        return Err(refuse(format!("The credential cannot go into {name}.")));
    }
    Ok(name)
}

fn https_url(raw: &str) -> Result<Url, PortError> {
    let mut url = Url::parse(raw).map_err(|_| refuse("url is not a valid address."))?;
    if url.scheme() != "https" {
        return Err(refuse("url must start with https://."));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(refuse("url cannot hold a user name or password."));
    }
    url.set_fragment(None);
    address::check_literal(&url)?;
    Ok(url)
}

fn request_target(url: &Url, call: &CredentialCall) -> Result<String, PortError> {
    use sha2::{Digest as _, Sha256};
    let auth = match &call.auth {
        CredentialAuth::Bearer => ("bearer", None, None),
        CredentialAuth::Basic { username } => ("basic", username.as_ref(), None),
        CredentialAuth::Header { name, prefix } => ("header", Some(name), prefix.as_ref()),
    };
    let parts = (&call.method, url.as_str(), &call.headers, &call.body, auth);
    let bytes = serde_json::to_vec(&parts).map_err(|_| refuse("Cannot encode this request."))?;
    Ok(hex::encode(Sha256::digest(bytes)))
}

impl Outgoing {
    pub(crate) fn new(call: CredentialCall) -> Result<Self, PortError> {
        let url = https_url(&call.url)?;
        let carrier = carrier(&call.auth)?;
        let mut headers = HeaderMap::new();
        for (name, value) in &call.headers {
            let name = header_name(name)?;
            if name == carrier || RESERVED.contains(&name.as_str()) {
                return Err(refuse(format!("The header {name} cannot be set.")));
            }
            let value = HeaderValue::from_str(value)
                .map_err(|_| refuse(format!("The value of {name} is not valid.")))?;
            headers.insert(name, value);
        }
        let target = request_target(&url, &call)?;
        Ok(Self {
            url,
            target,
            method: Method::from_bytes(call.method.as_bytes())
                .map_err(|_| refuse("method is not valid."))?,
            headers,
            body: call.body,
            auth: call.auth,
            carrier,
        })
    }

    pub(super) fn credential_header(
        &self,
        value: &SecretValue,
    ) -> Result<(HeaderName, HeaderValue), PortError> {
        let token = self.basic_token(value);
        let token = token.as_ref().map_or("", SecretValue::expose);
        let value = value.expose().trim();
        let text = SecretValue::new(match &self.auth {
            CredentialAuth::Bearer => format!("Bearer {value}"),
            CredentialAuth::Basic { .. } => format!("Basic {token}"),
            CredentialAuth::Header { prefix, .. } => {
                format!("{}{value}", prefix.as_deref().unwrap_or_default())
            }
        });
        let mut header = HeaderValue::from_bytes(text.expose().as_bytes()).map_err(|_| {
            refuse("The credential's value or auth.prefix cannot be sent in a header.")
        })?;
        header.set_sensitive(true);
        Ok((self.carrier.clone(), header))
    }

    fn basic_token(&self, value: &SecretValue) -> Option<SecretValue> {
        let CredentialAuth::Basic { username } = &self.auth else {
            return None;
        };
        let value = value.expose().trim();
        let name = username.as_ref().map(|name| format!("{name}:"));
        let pair = SecretValue::new(format!("{}{value}", name.unwrap_or_default()));
        Some(SecretValue::new(STANDARD.encode(pair.expose())))
    }

    /// What must not come back: the value, the password in one that holds a
    /// user name too, and the token of a Basic header.
    pub(super) fn secrets(&self, value: &SecretValue) -> (Vec<SecretValue>, Option<SecretValue>) {
        let whole = value.expose().trim();
        let password = match &self.auth {
            CredentialAuth::Basic { username: None } => whole.split_once(':'),
            _ => None,
        };
        let password = password.map(|(_, password)| password);
        let secrets = std::iter::once(whole).chain(password);
        let secrets = secrets.map(|secret| SecretValue::new(secret.to_string()));
        (secrets.collect(), self.basic_token(value))
    }
}
