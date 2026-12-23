//! `CredentialUse` over the credential store: the checks and the value come
//! from there, the request goes out through `credential_http`.

use std::sync::Arc;

use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::ports::{
    Approval, BoxFuture, CredentialCall, CredentialUse, Sent, UsableCredential,
};

use crate::credential_http::{Outbound, Outgoing};
use crate::credentials::{CredentialFailure, CredentialService, Refusal, Standing};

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
            .resolve_in(chat_id, &credential, &url, &method)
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
            "This chat cannot use credentials here. The user has to open Mainframe on a Mac \
             that is connected to this computer first.",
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

impl CredentialUse for DaemonCredentialUse {
    fn list(&self, chat_id: &str) -> BoxFuture<'_, Result<Vec<UsableCredential>, PortError>> {
        let chat_id = chat_id.to_string();
        Box::pin(async move { self.service.usable_in(&chat_id).await.map_err(not_asked) })
    }

    fn send(&self, chat_id: &str, call: CredentialCall) -> BoxFuture<'_, Result<Sent, PortError>> {
        let chat_id = chat_id.to_string();
        Box::pin(async move { self.send_as(&chat_id, call).await })
    }

    fn ask(
        &self,
        chat_id: &str,
        call: &CredentialCall,
    ) -> BoxFuture<'_, Result<Approval, PortError>> {
        let (chat_id, name, access) = (chat_id.to_string(), call.credential.clone(), call.access());
        Box::pin(async move {
            let standing = self.service.ask_in(&chat_id, &name, access).await;
            Ok(match standing.map_err(not_asked)? {
                Standing::Waiting => Approval::Waiting,
                Standing::Ended => Approval::Ended,
            })
        })
    }
}
