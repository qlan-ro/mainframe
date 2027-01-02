//! Who may call the approval commands, decided by the app's real capabilities.

use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{get_ipc_response, mock_builder, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

use super::desk::Desk;
use super::fakes::{grant_request, no_known_workers, FakeDaemon, FakeKeys};
use super::WINDOW_LABEL;

fn call(command: &str, body: serde_json::Value) -> InvokeRequest {
    InvokeRequest {
        cmd: format!("plugin:credential-approval|{command}"),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        }
        .parse()
        .unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    }
}

#[test]
fn only_the_approval_window_can_see_or_decide_a_request() {
    let daemon = FakeDaemon::new(grant_request());
    let desk = Desk::new(Box::new(FakeKeys::documented()), no_known_workers());
    desk.open(daemon.as_worker(), "req-1", 0).unwrap();
    let app = mock_builder()
        .plugin(super::init())
        .manage(desk)
        .build(crate::context())
        .unwrap();
    let window = |label: &str| {
        WebviewWindowBuilder::new(&app, label, WebviewUrl::App("approval.html".into()))
            .build()
            .unwrap()
    };
    let id = serde_json::json!({ "requestId": "req-1" });
    for label in ["main", "preview-1"] {
        let window = window(label);
        for command in [
            "show",
            "approve",
            "decline",
            "dismiss",
            "open_session",
            "fit",
        ] {
            let refused = get_ipc_response(&window, call(command, id.clone()));
            let reason = refused.unwrap_err().to_string();
            assert!(
                reason.contains("not allowed"),
                "{label} {command}: {reason}"
            );
        }
    }

    let approval = window(WINDOW_LABEL);
    let shown = get_ipc_response(&approval, call("show", serde_json::json!({})));
    let shown: serde_json::Value = shown.unwrap().deserialize().unwrap();
    assert_eq!(shown["request"]["grant"]["granteeName"], "Finch");
    let hasty = get_ipc_response(&approval, call("approve", id)).unwrap_err();
    assert_eq!(hasty["code"], "too_soon");
    assert_eq!(daemon.signatures(), 0);
    assert!(app.state::<Desk>().close().is_some(), "still waiting");
}
