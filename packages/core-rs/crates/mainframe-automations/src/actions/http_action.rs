//! `http.request` returns `{status: number, body: text}`. The body is raw response text regardless
//! of content type. Non-2xx (>= 400; redirects are followed) fails the step, like run_command's
//! non-zero-exit convention.

use std::collections::BTreeMap;
use std::time::Duration;

use mainframe_types::BoxFuture;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderName, HeaderValue};
use serde::de::Error as _;
use serde::{Deserialize, Deserializer};
use serde_json::{Value, json};

use crate::tokens::TokenValue;

use super::http::{body_snippet, client};
use super::manifest::{
    ActionAuth, ActionField, ActionGroup, ActionManifest, ActionMeta, ActionOutput,
    ActionOutputType, ActionParam,
};
use super::{Action, ActionCtx, ActionError, ActionOutputs, parse_input};

const DEFAULT_TIMEOUT_MS: u64 = 30_000;
const MAX_TIMEOUT_MS: u64 = 120_000;

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
enum Method {
    Get,
    Post,
    Put,
    Patch,
    Delete,
}

impl From<Method> for reqwest::Method {
    fn from(method: Method) -> Self {
        match method {
            Method::Get => reqwest::Method::GET,
            Method::Post => reqwest::Method::POST,
            Method::Put => reqwest::Method::PUT,
            Method::Patch => reqwest::Method::PATCH,
            Method::Delete => reqwest::Method::DELETE,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HttpInput {
    #[serde(default)]
    method: Option<Method>,
    url: String,
    #[serde(default, deserialize_with = "headers_param")]
    headers: BTreeMap<String, String>,
    /// `string | object | array` — other JSON types are rejected below.
    #[serde(default)]
    body: Option<Value>,
    #[serde(default, deserialize_with = "timeout_param")]
    timeout_ms: Option<u64>,
}

/// A step's params all arrive as text, so a map comes in as its JSON.
fn headers_param<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<BTreeMap<String, String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Headers {
        Map(BTreeMap<String, String>),
        Text(String),
    }
    match Headers::deserialize(deserializer)? {
        Headers::Map(map) => Ok(map),
        Headers::Text(text) if text.trim().is_empty() => Ok(BTreeMap::new()),
        Headers::Text(text) => serde_json::from_str(&text)
            .map_err(|_| D::Error::custom("headers must be a JSON object of strings")),
    }
}

fn timeout_param<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<u64>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Timeout {
        Number(u64),
        Text(String),
    }
    match Timeout::deserialize(deserializer)? {
        Timeout::Number(ms) => Ok(Some(ms)),
        Timeout::Text(text) if text.trim().is_empty() => Ok(None),
        Timeout::Text(text) => text
            .trim()
            .parse()
            .map(Some)
            .map_err(|_| D::Error::custom("timeoutMs must be a whole number of milliseconds")),
    }
}

pub struct HttpRequestAction {
    client: Result<reqwest::Client, reqwest::Error>,
}

impl HttpRequestAction {
    pub fn new() -> Self {
        Self { client: client() }
    }
}

impl Default for HttpRequestAction {
    fn default() -> Self {
        Self::new()
    }
}

/// The manifest, readable without building the action (see
/// `actions::known_manifest`).
pub(crate) fn http_request_manifest() -> ActionManifest {
    ActionManifest::new(
        ActionMeta {
            id: "http.request",
            title: "HTTP request",
            group: ActionGroup::Builtin,
            auth: ActionAuth::Token,
            credential_label_hint: None,
            outputs: vec![
                ActionOutput::new("status", ActionOutputType::Number),
                ActionOutput::new("body", ActionOutputType::Text),
            ],
            idempotent: false,
        },
        param_specs(),
        Value::Bool(false),
    )
}

impl Action for HttpRequestAction {
    fn manifest(&self) -> ActionManifest {
        http_request_manifest()
    }

    fn execute<'a>(
        &'a self,
        params: &'a Value,
        ctx: &'a ActionCtx,
    ) -> BoxFuture<'a, Result<ActionOutputs, ActionError>> {
        Box::pin(async move {
            let input: HttpInput = parse_input("http.request", params)?;
            let url = reqwest::Url::parse(&input.url).map_err(|err| {
                invalid(format!("url '{}' is not a valid URL ({err})", input.url))
            })?;
            let host = url.host_str().unwrap_or_default().to_string();
            let timeout_ms = input.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
            if timeout_ms == 0 || timeout_ms > MAX_TIMEOUT_MS {
                return Err(invalid(format!(
                    "timeoutMs must be between 1 and {MAX_TIMEOUT_MS}"
                )));
            }

            let mut headers = request_headers(&input, ctx)?;

            let method = input.method.unwrap_or(Method::Get);
            let mut request = self
                .client
                .as_ref()
                .map_err(|err| ActionError(format!("HTTP client initialization failed: {err}")))?
                .request(method.into(), url)
                .timeout(Duration::from_millis(timeout_ms));
            if let Some(body) = &input.body {
                let (text, is_json) = request_body(body)?;
                if is_json && !headers.contains_key(CONTENT_TYPE) {
                    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
                }
                request = request.body(text);
            }

            let response = request
                .headers(headers)
                .send()
                .await
                .map_err(|err| no_answer(&host, &input.url, &err))?;
            let status = response.status().as_u16();
            let body = response
                .text()
                .await
                .map_err(|err| no_answer(&host, &input.url, &err))?;
            if status >= 400 {
                return Err(refused(&host, &input.url, status, &body));
            }

            Ok(response_outputs(status, body))
        })
    }
}

/// The first line is for the person. The second says what happened on the wire.
fn no_answer(host: &str, url: &str, err: &reqwest::Error) -> ActionError {
    ActionError(format!(
        "{host} didn’t answer\nHTTP request to {url} failed: {err}"
    ))
}

fn refused(host: &str, url: &str, status: u16, body: &str) -> ActionError {
    let what = if status < 500 {
        "didn’t accept the request"
    } else {
        "answered with an error"
    };
    let snippet = body_snippet(body);
    ActionError(format!(
        "{host} {what}\nHTTP {status} from {url}: {snippet}"
    ))
}

/// The body text, and whether it is a JSON object or array.
fn request_body(body: &Value) -> Result<(String, bool), ActionError> {
    match body {
        Value::String(text) => {
            let is_json = matches!(
                serde_json::from_str(text),
                Ok(Value::Object(_) | Value::Array(_))
            );
            Ok((text.clone(), is_json))
        }
        Value::Object(_) | Value::Array(_) => Ok((body.to_string(), true)),
        _ => Err(invalid("body must be a string, object, or array".into())),
    }
}

fn build_headers(input: &BTreeMap<String, String>) -> Result<HeaderMap, ActionError> {
    let mut headers = HeaderMap::new();
    for (name, value) in input {
        let header_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| invalid(format!("'{name}' is not a valid header name")))?;
        let header_value = HeaderValue::from_str(value)
            .map_err(|_| invalid(format!("header '{name}' has an invalid value")))?;
        headers.insert(header_name, header_value);
    }
    Ok(headers)
}

fn invalid(detail: String) -> ActionError {
    ActionError(format!("invalid input for 'http.request': {detail}"))
}

fn param_specs() -> Vec<ActionParam> {
    vec![
        ActionParam::field(
            ActionField::select(
                "method",
                "Method",
                &["GET", "POST", "PUT", "PATCH", "DELETE"],
            ),
            json!({"type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE"], "default": "GET"}),
        ),
        ActionParam::field(
            ActionField::chip("url", "URL").placeholder("https://api.example.com/…"),
            json!({"type": "string", "format": "uri"}),
        )
        .required(),
        ActionParam::hidden(
            "headers",
            json!({"type": "object", "additionalProperties": {"type": "string"}}),
        ),
        ActionParam::field(
            ActionField::chiparea("body", "Body"),
            json!({"anyOf": [{"type": "string"}, {"type": "object"}, {"type": "array"}]}),
        ),
        ActionParam::hidden(
            "timeoutMs",
            json!({"type": "integer", "minimum": 1, "maximum": 120000, "default": 30000}),
        ),
    ]
}

fn request_headers(input: &HttpInput, ctx: &ActionCtx) -> Result<HeaderMap, ActionError> {
    let mut headers = build_headers(&input.headers)?;
    if let Some(creds) = &ctx.creds
        && !headers.contains_key(AUTHORIZATION)
    {
        let bearer = HeaderValue::from_str(&format!("Bearer {}", creds.token))
            .map_err(|_| invalid("credential token is not a valid header value".into()))?;
        headers.insert(AUTHORIZATION, bearer);
    }
    headers.insert(
        HeaderName::from_static("x-idempotency-key"),
        HeaderValue::from_str(&ctx.idempotency_key)
            .unwrap_or_else(|_| HeaderValue::from_static("")),
    );

    Ok(headers)
}

fn response_outputs(status: u16, body: String) -> ActionOutputs {
    let mut outputs = ActionOutputs::new();
    outputs.insert("status".to_string(), TokenValue::Number(f64::from(status)));
    outputs.insert("body".to_string(), TokenValue::Text(body));
    outputs
}
