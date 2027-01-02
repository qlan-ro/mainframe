//! `credential_request`: one HTTPS request with a stored credential. The
//! daemon puts the value in and takes it out of everything that comes back.
//! While no grant covers the call it waits for the user, like `chat_wait`.

use std::collections::BTreeMap;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::Instant;

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ErrorCode, ToolError};
use crate::input::{
    Validate, check_len, check_opt_len, check_timeout, object_schema, parse_args, string_schema,
    timeout_schema,
};
use crate::policy::{DEFAULT_WAIT_MS, MAX_APPROVAL_WAIT_MS, TEXT_MAX, slice_of};
use crate::ports::{
    Approval, CredentialAnswer, CredentialAuth, CredentialCall, CredentialUse, Sent,
};
use crate::service::OrchestrationService;

const METHODS: [&str; 6] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
const NAME_MAX: usize = 200;
const URL_MAX: usize = 4_096;
const MAX_HEADERS: usize = 30;
const HEADER_MAX: usize = 2_000;
/// A decision reaches the store without an event, so the wait looks this often.
const LOOK_EVERY: Duration = Duration::from_secs(1);

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Make a request with a stored credential",
        description: "Make one HTTPS request with a credential the user stored in Mainframe. \
            Mainframe adds the value itself; you never see it, and it is removed from the answer. \
            credential_list names the credentials and the hosts each one is for. The first use in \
            a chat needs the user's approval on their Mac: the call then waits a short while and \
            returns status waiting_for_approval with nothing sent. Call it again with the same \
            arguments and timeoutMs: remainingMs to keep waiting, or end your turn. Redirects are \
            not followed: the answer has the location header, and following it is a new call to an \
            allowed host. Private and local addresses are refused. Long answers are cut, so ask \
            for small pages. Cookies are not returned.",
        input_schema: object_schema(properties(), &["credential", "url"]),
        read_only: false,
        destructive: true,
        idempotent: false,
    }
}

fn properties() -> Value {
    json!({
        "credential": string_schema(NAME_MAX, "The credential's name, from credential_list or from `@key:Name` in a message."),
        "url": string_schema(URL_MAX, "The full https:// address."),
        "method": { "enum": METHODS, "description": "Default GET." },
        "headers": {
            "type": "object",
            "maxProperties": MAX_HEADERS,
            "additionalProperties": { "type": "string", "maxLength": HEADER_MAX },
            "description": "Extra headers. The one that carries the credential cannot be set here."
        },
        "body": string_schema(TEXT_MAX, "The body as text. Set Content-Type to match it."),
        "auth": {
            "type": "object",
            "description": "How the server expects the credential. Default: bearer, which sends \
                `Authorization: Bearer <value>`. basic sends `username` and the value as the \
                password; without username, the stored value is `user:password`. header sends \
                `<name>: <prefix><value>`.",
            "properties": {
                "type": { "enum": ["bearer", "basic", "header"] },
                "username": string_schema(NAME_MAX, "For basic."),
                "name": string_schema(NAME_MAX, "For header, such as X-Api-Key."),
                "prefix": string_schema(NAME_MAX, "For header, such as `Token ` with its space.")
            },
            "required": ["type"],
            "additionalProperties": false
        },
        "timeoutMs": timeout_schema("How long to wait for an approval. Default 600000 (10 minutes).")
    })
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    credential: String,
    url: String,
    method: Option<String>,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    body: Option<String>,
    #[serde(default)]
    auth: CredentialAuth,
    timeout_ms: Option<u64>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_len("credential", &self.credential, 1, NAME_MAX)?;
        check_len("url", &self.url, 1, URL_MAX)?;
        let method = self.method.as_deref().unwrap_or("GET");
        if !METHODS.contains(&method) {
            return Err(ToolError::invalid(format!(
                "method must be one of {}",
                METHODS.join(", ")
            )));
        }
        if self.body.is_some() && matches!(method, "GET" | "HEAD") {
            return Err(ToolError::invalid(format!("{method} takes no body")));
        }
        check_opt_len("body", self.body.as_deref(), TEXT_MAX)?;
        if self.headers.len() > MAX_HEADERS {
            return Err(ToolError::invalid(format!(
                "headers must have at most {MAX_HEADERS} entries"
            )));
        }
        for (name, value) in &self.headers {
            check_len("a header name", name, 1, NAME_MAX)?;
            check_len("a header", value, 0, HEADER_MAX)?;
        }
        match &self.auth {
            CredentialAuth::Bearer => {}
            CredentialAuth::Basic { username } => {
                check_opt_len("auth.username", username.as_deref(), NAME_MAX)?;
            }
            CredentialAuth::Header { name, prefix } => {
                check_len("auth.name", name, 1, NAME_MAX)?;
                check_opt_len("auth.prefix", prefix.as_deref(), NAME_MAX)?;
            }
        }
        check_timeout("timeoutMs", self.timeout_ms)
    }
}

impl From<Input> for CredentialCall {
    fn from(input: Input) -> Self {
        Self {
            credential: input.credential,
            method: input.method.unwrap_or_else(|| "GET".into()),
            url: input.url,
            headers: input.headers,
            body: input.body,
            auth: input.auth,
        }
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let store = &svc.stored_credentials;
    // Before the turn is checked, so that a stop from here on is noticed.
    let stops = store.stops(&ctx.caller.chat_id);
    let caller = svc.active_caller(ctx).await?;
    let requested_ms = input.timeout_ms.unwrap_or(DEFAULT_WAIT_MS);
    let call = CredentialCall::from(input);
    if caller.plan_mode && !matches!(call.method.as_str(), "GET" | "HEAD") {
        return Err(ToolError::new(
            ErrorCode::PlanModeEscalationDenied,
            "In plan mode a credential may only be used with GET and HEAD.",
        ));
    }
    if store.declined(&caller.id, &call).await?
        && let Some(declined) = unsent(Approval::Declined)
    {
        return Err(declined);
    }
    if let Sent::Answer(answer) = store.send(&caller.id, call.clone()).await? {
        return answered(&answer);
    }
    let _slot = ctx.caller.begin_wait()?;
    let (slice, remaining_ms) = slice_of(requested_ms, MAX_APPROVAL_WAIT_MS);
    match wait(store.as_ref(), ctx, stops, &call, slice).await? {
        Some(answer) => answered(&answer),
        None => Ok(waiting(remaining_ms)),
    }
}

/// Sends the call once the user approved it. `None` while they have not.
async fn wait(
    store: &dyn CredentialUse,
    ctx: &CallCtx,
    stops: u64,
    call: &CredentialCall,
    slice: Duration,
) -> Result<Option<CredentialAnswer>, ToolError> {
    let chat_id = ctx.caller.chat_id.as_str();
    let deadline = Instant::now() + slice;
    let mut asked: Option<String> = None;
    let mut approved_before = false;
    loop {
        let request = store.ask(chat_id, call, stops, asked.as_deref()).await?;
        if ctx.abandoned.is_cancelled() {
            store.stopped_waiting(&request.id);
            return Err(CallCtx::wait_cancelled());
        }
        let approved = request.approval == Approval::Approved;
        if !approved && let Some(end) = unsent(request.approval) {
            return Err(end);
        }
        if let Sent::Answer(answer) = store.send(chat_id, call.clone()).await? {
            return Ok(Some(answer));
        }
        // Another call can have used the approval up; then this one asks anew.
        if approved && !std::mem::replace(&mut approved_before, approved) {
            asked = Some(request.id);
            continue;
        }
        if let Some(end) = unsent(request.approval) {
            return Err(end);
        }
        if Instant::now() >= deadline {
            store.stopped_waiting(&request.id);
            return Ok(None);
        }
        tokio::select! {
            () = ctx.abandoned.cancelled() => {
                store.stopped_waiting(&request.id);
                return Err(CallCtx::wait_cancelled());
            }
            () = tokio::time::sleep_until(deadline.min(Instant::now() + LOOK_EVERY)) => {}
        }
        asked = Some(request.id);
    }
}

/// Why a request that ended lets nothing through.
fn unsent(approval: Approval) -> Option<ToolError> {
    let (code, message) = match approval {
        Approval::Waiting => return None,
        Approval::Approved => (
            ErrorCode::CredentialRefused,
            "The user approved this, but the approval no longer holds. Nothing was sent. Call \
             again to ask them once more.",
        ),
        Approval::Declined => (
            ErrorCode::CredentialRefused,
            "The user declined this. Nothing was sent. Ask them before you try again.",
        ),
        Approval::Withdrawn => (
            ErrorCode::CredentialRefused,
            "This request ended before the user answered it. Nothing was sent.",
        ),
        Approval::Expired => (
            ErrorCode::ApprovalExpired,
            "Nobody answered the request in time, so it expired. The user did not decline it and \
             may not have seen it. Nothing was sent. Tell them that it has to be approved in \
             Mainframe on their Mac, and call again when they are there.",
        ),
    };
    Some(ToolError::new(code, message))
}

fn answered(answer: &CredentialAnswer) -> Result<Value, ToolError> {
    let mut result = serde_json::to_value(answer).map_err(ToolError::internal)?;
    result["status"] = json!("answered");
    if answer.body.is_none() {
        result["note"] = json!("The body is not plain text, so it is left out.");
    }
    if answer.http_status == 401 {
        result["note"] = json!(
            "The service refused the credential. If `auth` is right, say so and end your turn: \
             Mainframe then offers the user to replace the value, and tells you when to try again."
        );
    }
    Ok(result)
}

fn waiting(remaining_ms: u64) -> Value {
    let still_waiting = remaining_ms > 0;
    json!({
        "status": "waiting_for_approval",
        "stillWaiting": still_waiting,
        "waitTimedOut": !still_waiting,
        "remainingMs": still_waiting.then_some(remaining_ms),
        "note": "Nothing was sent. The user approves it in Mainframe on their Mac.",
    })
}

#[cfg(test)]
#[path = "credential_request_tests.rs"]
mod tests;
