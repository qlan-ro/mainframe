//! Requests an agent makes with a credential the user stored. The value stays
//! on the other side of this port: neither the tools nor the agent see it.

use std::collections::BTreeMap;

use mainframe_types::BoxFuture;
use mainframe_types::credential::CredentialAccess;
use serde::{Deserialize, Serialize};

use crate::errors::{ErrorCode, PortError, ToolError};

/// A credential as an agent may know it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsableCredential {
    pub name: String,
    pub hosts: Vec<String>,
    pub access: CredentialAccess,
    /// What the user already allowed this chat, if anything.
    pub approved: Option<CredentialAccess>,
}

/// Where the value goes in the request.
#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum CredentialAuth {
    /// `Authorization: Bearer <value>`.
    #[default]
    Bearer,
    /// `username:<value>`, or the value alone when it holds both parts.
    Basic { username: Option<String> },
    /// `<name>: <prefix><value>`.
    Header {
        name: String,
        prefix: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CredentialCall {
    /// The credential's name.
    pub credential: String,
    pub method: String,
    pub url: String,
    pub headers: BTreeMap<String, String>,
    pub body: Option<String>,
    pub auth: CredentialAuth,
}

impl CredentialCall {
    #[must_use]
    pub fn access(&self) -> CredentialAccess {
        if CredentialAccess::Read.allows_method(&self.method) {
            CredentialAccess::Read
        } else {
            CredentialAccess::ReadWrite
        }
    }
}

/// What the server said, without the value in any form.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialAnswer {
    pub http_status: u16,
    pub headers: BTreeMap<String, String>,
    /// Absent when the body is no plain text.
    pub body: Option<String>,
    pub body_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Sent {
    Answer(CredentialAnswer),
    /// Nothing was sent: no grant covers the call yet.
    NeedsApproval,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Approval {
    Waiting,
    Approved,
    Declined,
    /// Nobody decided in time, so perhaps nobody saw it.
    Expired,
    /// It ended without the user: what it asked for, or who asked, is gone.
    Withdrawn,
}

/// One request to the user. Several calls may wait for the same one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApprovalRequest {
    pub id: String,
    pub approval: Approval,
}

/// Who is asking comes from what is stored about `chat_id`.
pub trait CredentialUse: Send + Sync {
    fn list(&self, chat_id: &str) -> BoxFuture<'_, Result<Vec<UsableCredential>, PortError>>;

    /// Makes the request if a grant covers it.
    fn send(&self, chat_id: &str, call: CredentialCall) -> BoxFuture<'_, Result<Sent, PortError>>;

    /// Whether the user declined this same call after it went back to its
    /// agent. Told once.
    fn declined(
        &self,
        chat_id: &str,
        call: &CredentialCall,
    ) -> BoxFuture<'_, Result<bool, PortError>>;

    /// How often the chat's agent was stopped or crashed so far.
    fn stops(&self, chat_id: &str) -> u64;

    /// Asks the user to approve `call` for this chat, once while it waits.
    /// Refused when the agent stopped since it had `stops`. A
    /// call that goes on waiting names its request in `waits_for` and hears how
    /// that one ended.
    fn ask(
        &self,
        chat_id: &str,
        call: &CredentialCall,
        stops: u64,
        waits_for: Option<&str>,
    ) -> BoxFuture<'_, Result<ApprovalRequest, PortError>>;

    /// A call went back to its agent while `request` waited. The same call, made
    /// again, hears how it ended.
    fn stopped_waiting(&self, request: &str);

    /// Asks the user to type `name` into this chat's `.env.local`.
    fn ask_env_key(&self, chat_id: &str, name: &str) -> BoxFuture<'_, Result<(), PortError>>;
}

/// The service's default until the daemon attaches its store.
pub(crate) struct NoCredentials;

fn unavailable<T: Send + 'static>() -> BoxFuture<'static, Result<T, PortError>> {
    Box::pin(async {
        Err(PortError::Public(ToolError::new(
            ErrorCode::CredentialUnavailable,
            "Stored credentials are unavailable here.",
        )))
    })
}

impl CredentialUse for NoCredentials {
    fn list(&self, _: &str) -> BoxFuture<'_, Result<Vec<UsableCredential>, PortError>> {
        unavailable()
    }

    fn send(&self, _: &str, _: CredentialCall) -> BoxFuture<'_, Result<Sent, PortError>> {
        unavailable()
    }

    fn declined(&self, _: &str, _: &CredentialCall) -> BoxFuture<'_, Result<bool, PortError>> {
        unavailable()
    }

    fn stops(&self, _: &str) -> u64 {
        0
    }

    fn ask(
        &self,
        _: &str,
        _: &CredentialCall,
        _: u64,
        _: Option<&str>,
    ) -> BoxFuture<'_, Result<ApprovalRequest, PortError>> {
        unavailable()
    }

    fn stopped_waiting(&self, _: &str) {}

    fn ask_env_key(&self, _: &str, _: &str) -> BoxFuture<'_, Result<(), PortError>> {
        unavailable()
    }
}
