use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{AdapterSession as _, BoxFuture};
use mainframe_types::chat::ChatStatus;
use mainframe_types::orchestration::{AgentOutboxEntry, OrchestrationMcpLaunch, SecretToken};

use super::tests::{chat_over, fake, manager};
use crate::orchestration_hooks::OrchestrationHooks;
use crate::test_support::FakeSession;

#[derive(Default)]
struct Recorder(Mutex<Vec<String>>);

impl Recorder {
    fn record(&self, call: String) {
        self.0.lock().unwrap().push(call);
    }
}

impl OrchestrationHooks for Recorder {
    fn issue_credential<'a>(
        &'a self,
        chat_id: &'a str,
        session_id: &'a str,
    ) -> BoxFuture<'a, Option<OrchestrationMcpLaunch>> {
        self.record(format!("issue {chat_id} {session_id}"));
        Box::pin(async {
            Some(OrchestrationMcpLaunch {
                url: "http://127.0.0.1:31415/mcp".into(),
                token: SecretToken::new("secret".into()),
                system_prompt: String::new(),
                only_these_tools: false,
            })
        })
    }
    fn revoke_credential(&self, chat_id: &str) {
        self.record(format!("revoke {chat_id}"));
    }
    fn on_chat_stopping<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async move { self.record(format!("stopping {chat_id}")) })
    }
    fn agent_outbox(&self, _chat_id: &str) -> Vec<AgentOutboxEntry> {
        Vec::new()
    }
}

#[tokio::test]
async fn a_spawn_carries_a_credential_only_with_hooks_and_the_end_revokes_it() {
    for hooked in [false, true] {
        let deps = fake(chat_over("c1", None, ChatStatus::Active), Vec::new());
        let session = FakeSession::with_activity(false, None);
        deps.set_session_to_return(session.clone());
        let mgr = manager(deps);
        let recorder = Arc::new(Recorder::default());
        if hooked {
            mgr.orchestration().attach(recorder.clone());
        }

        mgr.start_chat("c1").await;
        let options = session.spawn_options.lock().unwrap().clone().unwrap();
        let token = options
            .orchestration_mcp
            .map(|launch| launch.token.expose().to_string());
        assert_eq!(token, hooked.then(|| "secret".to_string()));

        mgr.orchestration().stopping("c1").await;
        mgr.end_chat("c1").await;
        let calls = recorder.0.lock().unwrap().clone();
        let issued = format!("issue c1 {}", session.id());
        let expected = [issued.as_str(), "stopping c1", "revoke c1"];
        assert_eq!(calls, expected[..if hooked { 3 } else { 0 }]);
    }
}
