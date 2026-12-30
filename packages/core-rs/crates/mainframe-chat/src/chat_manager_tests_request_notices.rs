//! What a phone's notification says about a request, and what may be pressed
//! on it without opening the session. A child module of `tests`, so it sees
//! its fakes.

use super::*;
use mainframe_adapter_codex::approval_handler::ApprovalHandler;
use mainframe_adapter_codex::types::RequestId;
use mainframe_types::adapter::{ControlBehavior, ControlRequest};
use serde_json::{Value, json};

const COMMAND: Option<&str> = Some("mfCommand");
const REVIEW: Option<&str> = Some("mfReview");
const OPEN_ONLY: Option<&str> = None;

struct Phone {
    deps: Arc<FakeDeps>,
    mgr: ChatManager,
    session: Arc<RecSession>,
}

impl Phone {
    fn new() -> Self {
        let deps = FakeDeps::arc();
        *deps.push.permission.lock().unwrap() = true;
        let mgr = ChatManager::new(deps.clone());
        let session = RecSession::new("c1", true, true);
        let chat = working_chat("c1", Some("Quota refresh"), true);
        seed_active(&mgr, "c1", chat, session.clone());
        Self { deps, mgr, session }
    }

    fn claude_asks(&self, tool: &str, input: Value) {
        let request: ControlRequest = serde_json::from_value(json!({
            "requestId": "req_1", "toolName": tool, "toolUseId": "toolu_1",
            "input": input, "suggestions": [],
        }))
        .unwrap();
        self.mgr
            .event_handler
            .build_sink("c1", None)
            .on_permission(request);
    }

    /// The Codex app-server's own request, through the adapter that reads it.
    fn codex_asks(&self, method: &str, params: Value) -> (ApprovalHandler, Arc<Mutex<Vec<Value>>>) {
        let handler = ApprovalHandler::new(self.mgr.event_handler.build_sink("c1", None));
        let replies = Arc::new(Mutex::new(Vec::new()));
        let sent = replies.clone();
        let respond = Box::new(move |_, reply| {
            sent.lock().unwrap().push(reply);
            Ok(())
        });
        handler.handle_request(method, &params, RequestId::Number(7), respond);
        (handler, replies)
    }

    fn notice(&self) -> (String, Option<&'static str>, String) {
        let notices = self.deps.push.notices.lock().unwrap();
        let notice = notices.last().unwrap();
        assert_eq!(notice.title, "Quota refresh");
        (notice.body.clone(), notice.category, notice.id.clone())
    }

    /// Whether each button of the notification is refused or taken, tried on
    /// a request that stays open until one is.
    async fn buttons(&self, command: &str) -> (bool, bool) {
        let id = self.notice().2;
        let allow = ControlBehavior::Allow;
        let allowed = self
            .mgr
            .answer_notice("c1", &id, allow, Some(command))
            .await;
        let deny = ControlBehavior::Deny;
        let rejected = !allowed && self.mgr.answer_notice("c1", &id, deny, None).await;
        (allowed, rejected)
    }
}

#[tokio::test]
async fn a_claude_command_is_allowed_from_the_notice_only_when_all_of_it_shows() {
    let long = format!("pnpm test {}", "a".repeat(71));
    for (case, input, buttons) in [
        ("alone", json!({"command": "pnpm test"}), COMMAND),
        (
            "described",
            json!({"command": "pnpm test", "description": "Run the tests", "timeout": 600_000}),
            COMMAND,
        ),
        (
            "in the background",
            json!({"command": "pnpm dev", "description": "dev", "run_in_background": true}),
            OPEN_ONLY,
        ),
        (
            "outside the sandbox",
            json!({"command": "pnpm test", "description": "t", "dangerouslyDisableSandbox": true}),
            OPEN_ONLY,
        ),
        (
            "an input nobody knows yet",
            json!({"command": "pnpm test", "env": {"CI": "1"}}),
            OPEN_ONLY,
        ),
        (
            "a description that is not text",
            json!({"command": "pnpm test", "description": {"run": "ls"}}),
            OPEN_ONLY,
        ),
        ("81 characters", json!({"command": long}), REVIEW),
        ("two lines", json!({"command": "pwd\nls"}), REVIEW),
        (
            "other letters",
            json!({"command": "echo \u{202e}sl"}),
            REVIEW,
        ),
    ] {
        let phone = Phone::new();
        let command = input["command"].as_str().unwrap().to_string();
        phone.claude_asks("Bash", input);
        let (body, category, _) = phone.notice();
        assert_eq!(body, format!("Wants to run: {command}"), "{case}");
        assert_eq!(category, buttons, "{case}");
        let taken = phone.buttons(&command).await;
        assert_eq!(taken, (buttons == COMMAND, buttons == REVIEW), "{case}");
    }
}

const RUN: &str = "item/commandExecution/requestApproval";
const EDIT: &str = "item/fileChange/requestApproval";
const OUTSIDE: &str = "Wants to run outside the sandbox: /bin/zsh -lc 'pnpm test'";

/// All that Codex 0.177.1 sends for a plain command. `RecSession` runs in `/tmp/test`.
fn codex_command(extra: Value) -> Value {
    let mut params = json!({
        "kind": "command", "threadId": "thread-1", "turnId": "turn-1", "itemId": "command-1",
        "approvalId": null, "environmentId": "local", "startedAtMs": 1,
        "command": "/bin/zsh -lc 'pnpm test'", "cwd": "/tmp/test",
        "commandActions": [{"type": "unknown", "command": "pnpm test"}],
        "proposedExecpolicyAmendment": ["pnpm", "test"],
        "availableDecisions": ["accept", "cancel"],
    });
    params
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    params
}

#[tokio::test]
async fn a_codex_command_is_accepted_once_or_declined_from_the_notice() {
    let asked = json!({"reason": "Run the tests outside the sandbox?"});
    for (behavior, command, extra, decision) in [
        (
            ControlBehavior::Allow,
            Some("/bin/zsh -lc 'pnpm test'"),
            json!({}),
            "accept",
        ),
        (ControlBehavior::Deny, None, asked, "decline"),
    ] {
        let phone = Phone::new();
        let (codex, replies) = phone.codex_asks(RUN, codex_command(extra));
        let (body, category, id) = phone.notice();
        assert_eq!(body, OUTSIDE);
        assert_eq!(category, COMMAND);

        assert!(phone.mgr.answer_notice("c1", &id, behavior, command).await);

        let answer = phone.session.responded_calls.lock().unwrap()[0].clone();
        codex.resolve(&answer).unwrap();
        assert_eq!(*replies.lock().unwrap(), [json!({"decision": decision})]);
    }
}

#[tokio::test]
async fn a_codex_request_that_grants_more_than_its_command_only_opens() {
    let network = json!({"host": "example.com", "protocol": "https"});
    for (case, params, body) in [
        (
            "another folder",
            codex_command(json!({"cwd": "/"})),
            OUTSIDE,
        ),
        (
            "more permissions",
            codex_command(json!({"additionalPermissions": {"network": {"enabled": true}}})),
            OUTSIDE,
        ),
        (
            "another computer",
            codex_command(json!({"environmentId": "build-server"})),
            OUTSIDE,
        ),
        (
            "a kind nobody knows yet",
            codex_command(json!({"kind": "humanCommand"})),
            OUTSIDE,
        ),
        (
            "an input nobody knows yet",
            codex_command(json!({"runAs": "root"})),
            OUTSIDE,
        ),
        (
            "the network",
            json!({"itemId": "i1", "networkApprovalContext": network}),
            "Wants to use the network",
        ),
        (
            "input to a running command",
            json!({"kind": "writeStdin", "itemId": "parent", "approvalId": "stdin-1",
                "command": "yes", "availableDecisions": ["accept", "cancel"]}),
            "Wants to type into a running command",
        ),
    ] {
        let phone = Phone::new();
        phone.codex_asks(RUN, params.clone());
        let (shown, category, _) = phone.notice();
        assert_eq!((shown.as_str(), category), (body, OPEN_ONLY), "{case}");
        let command = params["command"]
            .as_str()
            .unwrap_or("network-access https://example.com");
        assert_eq!(phone.buttons(command).await, (false, false), "{case}");
        assert!(phone.mgr.has_pending_permission("c1"), "{case}");
    }
}

#[tokio::test]
async fn an_edit_is_named_by_its_file_and_can_only_be_rejected() {
    let edit = json!({"file_path": "/Users/dev/secret-client/src/quota.ts",
        "old_string": "a", "new_string": "b"});
    let phone = Phone::new();
    phone.claude_asks("Edit", edit);
    let (body, category, _) = phone.notice();
    assert_eq!(
        (body.as_str(), category),
        ("Wants to change quota.ts", REVIEW)
    );
    assert_eq!(phone.buttons("Edit").await, (false, true));

    let phone = Phone::new();
    let (codex, replies) = phone.codex_asks(EDIT, json!({"itemId": "patch-1"}));
    let (body, category, _) = phone.notice();
    assert_eq!((body.as_str(), category), ("Wants to change files", REVIEW));
    assert_eq!(phone.buttons("file_change").await, (false, true));
    let answer = phone.session.responded_calls.lock().unwrap()[0].clone();
    codex.resolve(&answer).unwrap();
    assert_eq!(*replies.lock().unwrap(), [json!({"decision": "decline"})]);
}

#[tokio::test]
async fn a_notice_never_shows_a_code_name() {
    let question = json!({"questions": [{"question": "How should the API sign in?"}]});
    for (tool, input, detailed, plain) in [
        (
            "AskUserQuestion",
            question,
            "Asks: How should the API sign in?",
            "Asks a question",
        ),
        (
            "ExitPlanMode",
            json!({"plan": "1. Look"}),
            "Has a plan for you to review",
            "Has a plan for you to review",
        ),
        (
            "mcp__linear__create_issue",
            json!({"title": "Bug"}),
            "Wants to use a tool",
            "Wants to use a tool",
        ),
        (
            "Bash",
            json!({"command": "pwd"}),
            "Wants to run: pwd",
            "Wants to run a command",
        ),
    ] {
        let phone = Phone::new();
        phone.claude_asks(tool, input);
        assert_eq!(phone.notice().0, detailed);
        assert_eq!(phone.deps.push.pushes()[0].body, plain);
    }
}
