use std::sync::{Arc, Mutex};

use mainframe_types::credential::CredentialAccess;
use mainframe_types::sync::LockExt as _;

use crate::errors::PortError;
use crate::ports::{
    Approval, ApprovalRequest, BoxFuture, CredentialAnswer, CredentialCall, CredentialUse, Sent,
    UsableCredential,
};

/// A store whose user approves or declines when a test says so.
#[derive(Clone, Default)]
pub(super) struct FakeStore(pub(super) Arc<Mutex<State>>);

pub(super) type OnAsk = Box<dyn Fn(&mut State) + Send>;

#[derive(Default)]
pub(super) struct State {
    /// Runs at the ask of this number.
    pub(super) on_ask: Option<(usize, OnAsk)>,
    pub(super) approved: bool,
    pub(super) end: Option<Approval>,
    pub(super) env_keys: Vec<(String, String)>,
    pub(super) asked: usize,
    pub(super) sent: Vec<(String, CredentialCall)>,
}

impl CredentialUse for FakeStore {
    fn list(&self, _: &str) -> BoxFuture<'_, Result<Vec<UsableCredential>, PortError>> {
        Box::pin(async {
            Ok(vec![UsableCredential {
                name: "Staging API".into(),
                hosts: vec!["api.example.com".into()],
                access: CredentialAccess::ReadWrite,
                approved: None,
            }])
        })
    }

    fn send(&self, chat: &str, call: CredentialCall) -> BoxFuture<'_, Result<Sent, PortError>> {
        let mut state = self.0.lock_recover();
        let sent = if state.approved {
            state.sent.push((chat.into(), call));
            Sent::Answer(CredentialAnswer {
                http_status: 200,
                body: Some("ok".into()),
                ..Default::default()
            })
        } else {
            Sent::NeedsApproval
        };
        Box::pin(async { Ok(sent) })
    }

    fn declined(&self, _: &str, _: &CredentialCall) -> BoxFuture<'_, Result<bool, PortError>> {
        Box::pin(async { Ok(false) })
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
        let mut state = self.0.lock_recover();
        let asked = state.asked;
        state.asked += 1;
        if let Some((_, run)) = state.on_ask.take_if(|(at, _)| *at == asked + 1) {
            run(&mut state);
        }
        let approval = state.end.unwrap_or(Approval::Waiting);
        let id = "request".into();
        Box::pin(async move { Ok(ApprovalRequest { id, approval }) })
    }

    fn stopped_waiting(&self, _: &str) {}

    fn ask_env_key(&self, chat: &str, name: &str) -> BoxFuture<'_, Result<(), PortError>> {
        self.0
            .lock_recover()
            .env_keys
            .push((chat.into(), name.into()));
        Box::pin(async { Ok(()) })
    }
}
