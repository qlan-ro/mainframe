//! `CredentialUse` over the credential store: the checks and the value come
//! from there, the request goes out through `credential_http`.

use std::sync::{Arc, Weak};

use mainframe_chat::chat_manager::ChatManager;
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::ports::{
    Approval, ApprovalRequest, BoxFuture, CredentialCall, CredentialUse, Sent, UsableCredential,
};

use crate::credential_http::{Outbound, Outgoing};
use crate::credentials::{
    AgentCall, ChatAttention, CredentialFailure, CredentialService, Refusal, Standing,
};

pub struct DaemonCredentialUse {
    service: Arc<CredentialService>,
    outbound: Outbound,
}

impl DaemonCredentialUse {
    pub fn new(service: Arc<CredentialService>) -> Self {
        Self::over(service, Outbound::default())
    }

    pub(crate) fn over(service: Arc<CredentialService>, outbound: Outbound) -> Self {
        Self { service, outbound }
    }

    async fn send_as(&self, chat_id: &str, call: CredentialCall) -> Result<Sent, PortError> {
        let credential = call.credential.clone();
        let request = Outgoing::new(call)?;
        let (url, method) = (request.url.clone(), request.method.clone());
        let value = self
            .service
            .resolve_in(chat_id, &credential, &request)
            .await;
        let value = match value {
            Ok(value) => value,
            Err(Refusal::NeedsApproval) => return Ok(Sent::NeedsApproval),
            Err(refusal) => return Err(refused(refusal)),
        };
        let answer = self.outbound.send(request, value).await;
        let status = answer.as_ref().ok().map(|answer| answer.http_status);
        let host = url.host_str();
        tracing::info!(chat_id, credential, host, %method, status, "credential used by an agent");
        Ok(Sent::Answer(answer?))
    }
}

fn refused(refusal: Refusal) -> PortError {
    let (code, message) = match refusal {
        Refusal::Missing => (
            ErrorCode::CredentialNotFound,
            "There is no such credential, or its value is gone from where it was kept. \
             If credential_list names it, ask the user to replace its value in Settings.",
        ),
        Refusal::NoGrant => (
            ErrorCode::CredentialRefused,
            "This chat cannot use credentials here, because no Mac controls them on this \
             computer yet. If it is a Mac, the user has to open Mainframe on it. If it is a \
             server, they have to add it over SSH in Mainframe on their Mac, or start its daemon \
             with MAINFRAME_STRICT_AUTH=1 and pair the Mac with it.",
        ),
        Refusal::BotRemoved => (
            ErrorCode::CredentialRefused,
            "The bot of this chat was removed, so it can no longer use credentials.",
        ),
        Refusal::NeedsApproval => (
            ErrorCode::CredentialRefused,
            "The user has to approve this first.",
        ),
        Refusal::WrongHost => (
            ErrorCode::CredentialRefused,
            "The credential is not for this host. credential_list names its hosts.",
        ),
        Refusal::ReadOnly => (
            ErrorCode::CredentialRefused,
            "This credential may only read. Use GET or HEAD.",
        ),
        Refusal::Locked => (
            ErrorCode::CredentialUnavailable,
            "The system keychain is locked. Ask the user to unlock it.",
        ),
        Refusal::Unavailable => (
            ErrorCode::CredentialUnavailable,
            "The credential store cannot be read.",
        ),
    };
    PortError::Public(ToolError::new(code, message))
}

fn not_asked(failure: CredentialFailure) -> PortError {
    let code = match &failure {
        CredentialFailure::NotFound => return refused(Refusal::Missing),
        CredentialFailure::KeyMissing => return refused(Refusal::NoGrant),
        CredentialFailure::TooManyRequests => ErrorCode::RateLimited,
        CredentialFailure::InvalidGrant(_) => ErrorCode::CredentialRefused,
        _ => return PortError::Internal(format!("credential approval: {failure}")),
    };
    PortError::Public(ToolError::new(code, failure.to_string()))
}

/// Weak, because the chat manager holds the service.
struct WaitingChats(Weak<ChatManager>);

impl ChatAttention for WaitingChats {
    fn asked(&self, chat_id: &str) {
        if let Some(chats) = self.0.upgrade() {
            chats.announce_credential_request(chat_id);
        }
    }

    fn needs_key(&self, chat_id: &str, name: &str) {
        if let Some(chats) = self.0.upgrade() {
            chats.announce_env_key(chat_id, name);
        }
    }

    fn settled(&self, chat_id: &str) {
        if let Some(chats) = self.0.upgrade() {
            chats.emit_chat_updated(chat_id);
        }
    }
}

/// Makes a chat whose agent waits for an approval show that it does.
pub(super) fn show_waiting(chats: &Arc<ChatManager>, service: &Arc<CredentialService>) {
    chats.attach_credential_waits(service.clone());
    service.attach_attention(Arc::new(WaitingChats(Arc::downgrade(chats))));
}

impl CredentialUse for DaemonCredentialUse {
    fn list(&self, chat_id: &str) -> BoxFuture<'_, Result<Vec<UsableCredential>, PortError>> {
        let chat_id = chat_id.to_string();
        Box::pin(async move { self.service.usable_in(&chat_id).await.map_err(not_asked) })
    }

    fn send(&self, chat_id: &str, call: CredentialCall) -> BoxFuture<'_, Result<Sent, PortError>> {
        let chat_id = chat_id.to_string();
        Box::pin(async move { self.send_as(&chat_id, call).await })
    }

    fn ask_env_key(&self, chat_id: &str, name: &str) -> BoxFuture<'_, Result<(), PortError>> {
        let (chat_id, name) = (chat_id.to_string(), name.to_string());
        Box::pin(async move {
            let asked = self.service.ask_env_key(&chat_id, &name).await;
            asked.map_err(not_asked)
        })
    }

    fn declined(
        &self,
        chat_id: &str,
        call: &CredentialCall,
    ) -> BoxFuture<'_, Result<bool, PortError>> {
        let (chat_id, name, access) = (chat_id.to_string(), call.credential.clone(), call.access());
        let outgoing = Outgoing::new(call.clone());
        Box::pin(async move {
            let target = outgoing?.target;
            let declined = self.service.declined(&chat_id, &name, access, &target);
            declined.await.map_err(not_asked)
        })
    }

    fn stops(&self, chat_id: &str) -> u64 {
        self.service.stops(chat_id)
    }

    fn ask(
        &self,
        chat_id: &str,
        call: &CredentialCall,
        stops: u64,
        waits_for: Option<&str>,
    ) -> BoxFuture<'_, Result<ApprovalRequest, PortError>> {
        let waits_for = waits_for.map(str::to_string);
        let (chat_id, name, access) = (chat_id.to_string(), call.credential.clone(), call.access());
        let outgoing = Outgoing::new(call.clone());
        Box::pin(async move {
            let mut request = outgoing?;
            let target = request.target;
            if let Some(query) = request.url.query() {
                let masked = query
                    .split('&')
                    .map(|pair| match pair.split_once('=') {
                        Some((name, _)) => format!("{name}=***"),
                        None => pair.to_string(),
                    })
                    .collect::<Vec<_>>()
                    .join("&");
                request.url.set_query(Some(&masked));
            }
            let preview = format!("{} {}", request.method, request.url);
            let asked = self
                .service
                .ask_in(
                    &chat_id,
                    &name,
                    access,
                    AgentCall {
                        preview,
                        target,
                        stops,
                    },
                    waits_for.as_deref(),
                )
                .await
                .map_err(not_asked)?;
            let approval = match asked.standing {
                Standing::Waiting => Approval::Waiting,
                Standing::Approved => Approval::Approved,
                Standing::Declined => Approval::Declined,
                Standing::Withdrawn => Approval::Withdrawn,
                Standing::Expired => Approval::Expired,
            };
            Ok(ApprovalRequest {
                id: asked.request,
                approval,
            })
        })
    }

    fn stopped_waiting(&self, request: &str) {
        self.service.stopped_waiting(request);
    }
}
