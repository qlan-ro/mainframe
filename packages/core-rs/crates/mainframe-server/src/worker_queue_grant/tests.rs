use serde_json::json;
use wiremock::matchers::{body_json, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

const QUEUE: &str = "/v1/worker-access/queue";

type Change = (&'static str, Option<&'static str>);
type Row = (&'static str, Change, Result<bool, &'static str>);

fn vars(changed: Option<Change>) -> impl Fn(&str) -> Option<String> {
    move |name| {
        if let Some((key, value)) = changed
            && key == name
        {
            return value.map(str::to_owned);
        }
        match name {
            "MAINFRAME_WORKSPACE_ID" => Some("workspace_1".into()),
            "MAINFRAME_WORKER_PROJECT_ID" => Some("project_1".into()),
            "MAINFRAME_WORKER_ID" => Some("worker-1".into()),
            "MAINFRAME_QUEUE_CLOUD_URL" => Some("https://cloud.example/base".into()),
            _ => None,
        }
    }
}

#[test]
fn personal_and_shared_bot_daemons_have_no_workspace_queue() {
    assert_eq!(QueueGrantConfig::from_vars(|_| None), Ok(None));
    let bot = |name: &str| match name {
        "MAINFRAME_SHARED_BOT_ID" | "MAINFRAME_WORKER_PROJECT_ID" | "MAINFRAME_WORKER_ID" => {
            Some("id".to_string())
        }
        _ => None,
    };
    assert_eq!(QueueGrantConfig::from_vars(bot), Ok(None));
    assert!(
        QueueGrantConfig::from_vars(vars(Some(("MAINFRAME_SHARED_BOT_ID", Some("bot"))))).is_err()
    );
}

#[test]
fn config_needs_every_id_and_a_safe_cloud_url() {
    let config = QueueGrantConfig::from_vars(vars(None)).unwrap().unwrap();
    assert_eq!(
        config.queue_url.as_str(),
        "https://cloud.example/base/v1/worker-access/queue"
    );
    let rows: [Row; 9] = [
        (
            "missing workspace but queue configured",
            ("MAINFRAME_WORKSPACE_ID", None),
            Err("MAINFRAME_WORKSPACE_ID"),
        ),
        (
            "empty workspace",
            ("MAINFRAME_WORKSPACE_ID", Some("")),
            Err("MAINFRAME_WORKSPACE_ID"),
        ),
        (
            "missing project",
            ("MAINFRAME_WORKER_PROJECT_ID", None),
            Err("MAINFRAME_WORKER_PROJECT_ID"),
        ),
        (
            "bad worker",
            ("MAINFRAME_WORKER_ID", Some("a/b")),
            Err("MAINFRAME_WORKER_ID"),
        ),
        (
            "plain http",
            ("MAINFRAME_QUEUE_CLOUD_URL", Some("http://cloud.example")),
            Err("MAINFRAME_QUEUE_CLOUD_URL"),
        ),
        (
            "http to a name",
            ("MAINFRAME_QUEUE_CLOUD_URL", Some("http://localhost:8080")),
            Err("MAINFRAME_QUEUE_CLOUD_URL"),
        ),
        (
            "credentials",
            (
                "MAINFRAME_QUEUE_CLOUD_URL",
                Some("https://u:p@cloud.example"),
            ),
            Err("MAINFRAME_QUEUE_CLOUD_URL"),
        ),
        (
            "loopback v4",
            ("MAINFRAME_QUEUE_CLOUD_URL", Some("http://127.0.0.1:8080")),
            Ok(true),
        ),
        (
            "loopback v6",
            ("MAINFRAME_QUEUE_CLOUD_URL", Some("http://[::1]:8080")),
            Ok(true),
        ),
    ];
    for (name, change, expected) in rows {
        let parsed = QueueGrantConfig::from_vars(vars(Some(change)));
        assert_eq!(parsed.map(|config| config.is_some()), expected, "{name}");
    }
}

async fn answer(response: ResponseTemplate) -> QueueGrant {
    let cloud = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(QUEUE))
        .and(body_json(json!({
            "projectId": "project_1", "workerId": "worker-1", "workspaceId": "workspace_1"
        })))
        .respond_with(response)
        .mount(&cloud)
        .await;
    let uri = cloud.uri();
    let get = move |name: &str| match name {
        "MAINFRAME_QUEUE_CLOUD_URL" => Some(uri.clone()),
        other => vars(None)(other),
    };
    let config = QueueGrantConfig::from_vars(get).unwrap();
    CloudQueueGrant::new(config).check().await
}

#[tokio::test]
async fn only_an_explicit_answer_confirms_or_ends_the_grant() {
    let ok = |body| ResponseTemplate::new(200).set_body_json(body);
    let rows = [
        (
            "active",
            ok(json!({"data": {"active": true, "epoch": 0}})),
            QueueGrant::Active { epoch: 0 },
        ),
        (
            "regranted",
            ok(json!({"data": {"active": true, "epoch": 7}})),
            QueueGrant::Active { epoch: 7 },
        ),
        (
            "revoked",
            ok(json!({"data": {"active": false}})),
            QueueGrant::Ended,
        ),
        (
            "no epoch",
            ok(json!({"data": {"active": true}})),
            QueueGrant::Unavailable,
        ),
        (
            "negative epoch",
            ok(json!({"data": {"active": true, "epoch": -1}})),
            QueueGrant::Unavailable,
        ),
        (
            "not json",
            ResponseTemplate::new(200).set_body_string("ok"),
            QueueGrant::Unavailable,
        ),
        (
            "server error",
            ResponseTemplate::new(503),
            QueueGrant::Unavailable,
        ),
        (
            "refused",
            ResponseTemplate::new(403),
            QueueGrant::Unavailable,
        ),
        (
            "redirect",
            ResponseTemplate::new(307).insert_header("location", "https://elsewhere.example/"),
            QueueGrant::Unavailable,
        ),
    ];
    for (name, response, expected) in rows {
        assert_eq!(answer(response).await, expected, "{name}");
    }
}

#[tokio::test]
async fn an_unreachable_or_misconfigured_cloud_never_confirms() {
    let unreachable = |name: &str| match name {
        "MAINFRAME_QUEUE_CLOUD_URL" => Some("http://127.0.0.1:9".into()),
        other => vars(None)(other),
    };
    let config = QueueGrantConfig::from_vars(unreachable).unwrap();
    assert_eq!(
        CloudQueueGrant::new(config).check().await,
        QueueGrant::Unavailable
    );
    assert_eq!(
        CloudQueueGrant::new(None).check().await,
        QueueGrant::Unavailable
    );
}

/// Cloud as an SSH-installed worker sees it: only the public, authenticated route.
async fn public_cloud(credential: &str) -> MockServer {
    let cloud = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/v1/workspace-queue"))
        .and(header("authorization", format!("Bearer {credential}")))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({"data": {"active": true, "epoch": 3}})),
        )
        .mount(&cloud)
        .await;
    Mock::given(path("/v1/workspace-queue"))
        .respond_with(ResponseTemplate::new(401))
        .with_priority(9)
        .mount(&cloud)
        .await;
    cloud
}

#[tokio::test]
async fn a_worker_with_its_own_credential_confirms_grants_over_the_public_route() {
    let cloud = public_cloud("good").await;
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("queue.credential");
    let (uri, path) = (cloud.uri(), file.display().to_string());
    let get = move |name: &str| match name {
        "MAINFRAME_QUEUE_CLOUD_URL" => Some(uri.clone()),
        "MAINFRAME_QUEUE_CREDENTIAL_FILE" => Some(path.clone()),
        other => vars(None)(other),
    };
    let grant = CloudQueueGrant::new(QueueGrantConfig::from_vars(get).unwrap());
    assert_eq!(grant.check().await, QueueGrant::Unavailable);
    assert!(cloud.received_requests().await.unwrap().is_empty());

    let save =
        |text: &'static str| mainframe_runtime::fs::write_atomic(&file, text.as_bytes(), true);
    save("good").await.unwrap();
    assert_eq!(grant.check().await, QueueGrant::Active { epoch: 3 });
    assert!(file.exists());

    save("refused").await.unwrap();
    assert_eq!(grant.check().await, QueueGrant::Unavailable);
    assert!(
        !file.exists(),
        "the gateway fetches a new one only when it is gone"
    );
    credential::forget(&file, "refused".into()).await;
    save("good").await.unwrap();
    credential::forget(&file, "refused".into()).await;
    assert_eq!(grant.check().await, QueueGrant::Active { epoch: 3 });
}
