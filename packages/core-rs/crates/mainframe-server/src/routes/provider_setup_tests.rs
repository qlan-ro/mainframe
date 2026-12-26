//! Installing and signing in over REST, on a computer whose programs are all
//! scripted: nothing here downloads, installs or signs in to anything.

use std::sync::Arc;
use std::time::Duration;

use mainframe_runtime::auth::generate_token;
use mainframe_runtime::auth::local_provider_setup::local_provider_setup_token;
use mainframe_runtime::auth::local_voice::local_voice_token;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::events::DaemonEvent;
use mainframe_types::sync::LockExt as _;
use serde_json::{Value, json};
use tokio::sync::broadcast;

use crate::cli_update::run::RunOutcome;
use crate::ctx::AppCtx;
use crate::provider_setup::ProviderSetup;
use crate::provider_setup::fake::{Computer, PAGE};
use crate::routes::route_test_support::{RouteClient, answer};

const AUTH: &str = "provider-setup-secret-at-least-32-chars";
const LIST: &str = "GET /api/provider-setup";
const INSTALL: &str = "POST /api/provider-setup/claude/install";
const SIGN_IN: &str = "POST /api/provider-setup/claude/sign-in";
const CANCEL: &str = "DELETE /api/provider-setup/claude/sign-in";

#[path = "provider_setup_strict_tests.rs"]
mod strict;

struct App {
    client: RouteClient,
    computer: Arc<Computer>,
    events: broadcast::Receiver<DaemonEvent>,
    token: String,
}

impl App {
    async fn on(computer: Computer) -> Self {
        Self::with(computer, false).await
    }

    async fn with(computer: Computer, strict: bool) -> Self {
        let computer = Arc::new(computer);
        let events = computer.events.subscribe();
        let mut ctx = AppCtx::test_ctx();
        let ctx_mut = Arc::get_mut(&mut ctx).unwrap();
        ctx_mut.core.auth_secret = Some(AUTH.into());
        ctx_mut.core.strict_auth = strict;
        ctx_mut.services.provider_setup = Arc::new(ProviderSetup::new(computer.clone()));
        Self {
            client: RouteClient::start(ctx).await,
            computer,
            events,
            token: local_provider_setup_token(AUTH).unwrap(),
        }
    }

    async fn call(&self, route: &str) -> (u16, Value) {
        let request = self.client.request(route).bearer_auth(&self.token);
        let (status, body) = answer(request).await;
        (status.as_u16(), body)
    }

    async fn list(&self) -> Value {
        let (_, mut body) = answer(self.client.request(LIST)).await;
        body["data"].take()
    }

    /// Waits until this computer's app is shown the sign-in page.
    async fn page_shown(&self) {
        let shown = async || self.call(LIST).await.1["data"][0]["run"]["signInUrl"] == PAGE;
        poll_until(Duration::from_secs(10), Duration::from_millis(5), shown)
            .await
            .unwrap();
    }

    /// The next `run` a client is told of.
    async fn next(&mut self) -> Value {
        let event = tokio::time::timeout(Duration::from_secs(10), self.events.recv());
        let mut event = serde_json::to_value(event.await.unwrap().unwrap()).unwrap();
        assert_eq!(event["type"], "provider.setup.updated");
        assert_eq!(event["status"]["provider"], "claude");
        event["status"]["run"].take()
    }

    /// Every `run` a client is told of until the step ends.
    async fn until_ended(&mut self) -> Vec<Value> {
        let mut runs = vec![self.next().await];
        while runs.last().unwrap()["state"] == "running" {
            runs.push(self.next().await);
        }
        runs
    }

    async fn error_of(computer: Computer, route: &str) -> String {
        let mut app = Self::on(computer).await;
        assert_eq!(app.call(route).await.0, 200);
        let last = app.until_ended().await.pop().unwrap();
        assert_eq!(last["state"], "failed", "{last}");
        last["error"].as_str().unwrap().to_owned()
    }
}

#[tokio::test]
async fn only_the_app_on_this_computer_starts_a_step() {
    let app = App::on(Computer::default()).await;
    let phone = generate_token(AUTH, "phone", Some(0));
    let voice = local_voice_token(AUTH).unwrap();
    for route in [INSTALL, SIGN_IN, CANCEL] {
        for token in [None, Some("made-up"), Some(&*phone), Some(&*voice)] {
            let mut request = app.client.request(route);
            if let Some(token) = token {
                request = request.bearer_auth(token);
            }
            assert_eq!(answer(request).await.0, 403, "{route} {token:?}");
        }
        let request = app.client.request(route).bearer_auth(&app.token);
        let elsewhere = answer(request.header("x-forwarded-for", "203.0.113.7")).await;
        assert!(elsewhere.0.is_client_error(), "{route} from elsewhere");
    }
    assert!(app.computer.ran().is_empty());
}

#[tokio::test]
async fn an_install_reports_its_progress_and_the_installed_cli() {
    let mut app = App::on(Computer::default()).await;
    let before = app.list().await;
    assert_eq!(
        before[0],
        json!({
            "provider": "claude", "installed": false, "version": null, "account": "unknown",
            "installCommand": "curl -fsSL https://claude.ai/install.sh | bash",
            "signInCommand": "claude auth login",
            "docsUrl": "https://code.claude.com/docs/en/setup",
        })
    );
    assert_eq!(before[1]["provider"], "codex");

    let (status, body) = app.call(INSTALL).await;
    assert_eq!(
        (status, &body["data"]["run"]["state"]),
        (200, &json!("running"))
    );
    let runs = app.until_ended().await;
    assert!(runs.iter().any(|run| run["output"] == "Installing\n"));
    assert_eq!(
        runs.last().unwrap(),
        &json!({ "step": "install", "state": "succeeded", "output": "Installing\n",
                 "startedAt": 1_000, "finishedAt": 1_000 })
    );
    assert_eq!(app.computer.ran(), ["download", "install", "reload"]);
    let installer = app.computer.installer.lock_recover().clone().unwrap();
    assert!(!installer.parent().unwrap().exists());

    let after = app.list().await;
    assert_eq!(after[0]["version"], "2.1.0");
    assert_eq!(after[0]["account"], "signed-out");
}

#[tokio::test]
async fn an_installed_cli_is_left_alone() {
    let mut app = App::on(Computer::with_cli()).await;
    app.call(INSTALL).await;
    assert_eq!(app.until_ended().await.pop().unwrap()["state"], "succeeded");
    assert_eq!(app.computer.ran(), ["reload"]);
}

#[tokio::test]
async fn a_failed_install_says_why_in_plain_words() {
    let exited = RunOutcome::Exited;
    let install = |line, outcome| Computer {
        install: (line, outcome),
        ..Computer::default()
    };
    let download = |outcome| Computer {
        download: outcome,
        ..Computer::default()
    };
    let nothing = Computer {
        installs_nothing: true,
        ..Computer::default()
    };
    for (computer, expected) in [
        (download(exited(Some(6))), "Check your internet connection"),
        (download(RunOutcome::SpawnFailed("x".into())), "has no curl"),
        (
            install("oops", exited(Some(1))),
            "stopped before it was finished",
        ),
        (
            install("mkdir: Permission denied", exited(Some(1))),
            "isn't allowed to write",
        ),
        (install("", RunOutcome::TimedOut), "longer than 10 minutes"),
        (nothing, "can't find Claude Code"),
    ] {
        let error = App::error_of(computer, INSTALL).await;
        assert!(error.contains(expected), "{error}");
    }
}

#[tokio::test]
async fn only_the_app_on_this_computer_sees_the_sign_in_page() {
    let mut app = App::on(Computer {
        sign_in: None,
        ..Computer::with_cli()
    })
    .await;
    let phone = generate_token(AUTH, "phone", Some(0));
    app.call(SIGN_IN).await;
    app.page_shown().await;

    let list = || app.client.request(LIST);
    for (who, request) in [
        ("a local program", list()),
        ("a phone", list().bearer_auth(&phone)),
        ("a made-up token", list().bearer_auth("made-up")),
    ] {
        let (_, body) = answer(request).await;
        assert_eq!(body["data"][0]["run"]["state"], "running", "{who}");
        assert!(!body.to_string().contains("https://claude.com"), "{who}");
    }

    app.call(CANCEL).await;
    for run in app.until_ended().await {
        assert!(!run.to_string().contains("https://"), "{run}");
        assert_eq!(run["output"], "");
    }
    assert_eq!(
        app.call(LIST).await.1["data"][0]["run"]["signInUrl"],
        Value::Null
    );
}

#[tokio::test]
async fn a_finished_sign_in_reports_the_account() {
    let mut app = App::on(Computer::with_cli()).await;
    app.call(SIGN_IN).await;
    assert_eq!(app.until_ended().await.pop().unwrap()["state"], "succeeded");
    assert_eq!(app.list().await[0]["account"], "signed-in");
}

#[tokio::test]
async fn a_failed_sign_in_says_why() {
    let ended = Computer {
        sign_in: Some(RunOutcome::Exited(Some(1))),
        ..Computer::with_cli()
    };
    for (computer, expected) in [
        (ended, "ended before you were signed in"),
        (Computer::default(), "isn't installed on this computer"),
    ] {
        let error = App::error_of(computer, SIGN_IN).await;
        assert!(error.contains(expected), "{error}");
    }
}

#[tokio::test]
async fn a_cancelled_sign_in_frees_the_provider_for_the_next_step() {
    let mut app = App::on(Computer {
        sign_in: None,
        ..Computer::with_cli()
    })
    .await;
    assert_eq!(app.call(CANCEL).await.0, 200, "nothing to cancel yet");
    for _ in 0..2 {
        assert_eq!(app.call(SIGN_IN).await.0, 200);
        app.page_shown().await;
        assert_eq!(app.call(INSTALL).await.0, 409);
        app.call(CANCEL).await;
        assert_eq!(app.until_ended().await.pop().unwrap()["state"], "cancelled");
    }
}

#[tokio::test]
async fn a_computer_that_is_not_the_owner_s_alone_offers_only_the_instructions() {
    let app = App::on(Computer {
        blocked: Some("Not here."),
        ..Computer::default()
    })
    .await;
    assert_eq!(app.list().await[0]["blocked"], "Not here.");
    let (status, body) = app.call(INSTALL).await;
    assert_eq!((status, &body["error"]), (409, &json!("Not here.")));
    assert!(app.computer.ran().is_empty());
}
