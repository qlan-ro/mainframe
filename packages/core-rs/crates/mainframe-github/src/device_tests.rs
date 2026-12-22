//! GitHub device flow and token refresh over wiremock: `start()`, what each
//! token-endpoint answer means to `poll_once`, and `refresh`.

use serde_json::{Value, json};
use wiremock::matchers::{body_string_contains, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::{DeviceFlowError, GithubDeviceFlow, PollOutcome, TokenGrant};

const TOKEN_PATH: &str = "/login/oauth/access_token";

async fn flow(server: &MockServer, client_id: &'static str) -> GithubDeviceFlow {
    GithubDeviceFlow::with_urls(
        format!("{}/login/device/code", server.uri()),
        format!("{}{TOKEN_PATH}", server.uri()),
        client_id,
    )
    .unwrap()
}

/// A flow whose token endpoint answers `reply` to every request that
/// carries `form` (URL-encoded) in its body.
async fn token_endpoint(form: &str, reply: &Value) -> (MockServer, GithubDeviceFlow) {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(TOKEN_PATH))
        .and(body_string_contains("client_id=test-client"))
        .and(body_string_contains(form))
        .respond_with(ResponseTemplate::new(200).set_body_json(reply))
        .mount(&server)
        .await;
    let flow = flow(&server, "test-client").await;
    (server, flow)
}

fn grant(refresh_token: Option<&str>, expires_in: Option<u64>) -> TokenGrant {
    TokenGrant {
        access_token: "ghu_abc123".to_string(),
        refresh_token: refresh_token.map(str::to_string),
        expires_in,
    }
}

#[tokio::test]
async fn start_returns_the_user_code_and_verification_uri() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/login/device/code"))
        .and(body_string_contains("client_id=test-client"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "device_code": "dc-1",
            "user_code": "WDJB-MJHT",
            "verification_uri": "https://github.com/login/device",
            "expires_in": 900,
            "interval": 5,
        })))
        .expect(1)
        .mount(&server)
        .await;

    let started = flow(&server, "test-client").await.start().await.unwrap();

    assert_eq!(started.device_code, "dc-1");
    assert_eq!(started.user_code, "WDJB-MJHT");
    assert_eq!(started.verification_uri, "https://github.com/login/device");
    assert_eq!(started.interval, 5);
    assert_eq!(started.expires_in, 900);
}

#[tokio::test]
async fn start_reports_an_oauth_error_by_its_description() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/login/device/code"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({
            "error": "device_flow_disabled",
            "error_description": "Device Flow must be explicitly enabled for this App",
        })))
        .mount(&server)
        .await;

    let err = flow(&server, "test-client")
        .await
        .start()
        .await
        .unwrap_err();

    assert_eq!(
        err,
        DeviceFlowError::Rejected("Device Flow must be explicitly enabled for this App".into())
    );
}

/// No mock is mounted, so a request would fail wiremock's unmatched-call check.
#[tokio::test]
async fn without_a_configured_client_id_no_call_makes_a_request() {
    let server = MockServer::start().await;
    let flow = flow(&server, "").await;

    assert_eq!(flow.start().await, Err(DeviceFlowError::NotConfigured));
    assert_eq!(
        flow.poll_once("dc-1").await,
        Err(DeviceFlowError::NotConfigured)
    );
    assert_eq!(
        flow.refresh("ghr_1").await,
        Err(DeviceFlowError::NotConfigured)
    );
}

const DEVICE_GRANT: &str = "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code";

async fn assert_polls(cases: Vec<(&str, Value, PollOutcome)>) {
    for (name, reply, expected) in cases {
        let (_server, flow) = token_endpoint(DEVICE_GRANT, &reply).await;
        assert_eq!(flow.poll_once("dc-1").await, Ok(expected), "{name}");
    }
}

#[tokio::test]
async fn poll_maps_each_oauth_error() {
    assert_polls(vec![
        (
            "pending",
            json!({"error": "authorization_pending"}),
            PollOutcome::Pending,
        ),
        // GitHub's `interval` is already raised: it answered 10 to a flow that started at 5.
        (
            "slow_down",
            json!({"error": "slow_down", "interval": 10}),
            PollOutcome::SlowDown { interval: Some(10) },
        ),
        (
            "slow_down_without_interval",
            json!({"error": "slow_down"}),
            PollOutcome::SlowDown { interval: None },
        ),
        (
            "expired",
            json!({"error": "expired_token"}),
            PollOutcome::Expired,
        ),
        (
            "denied",
            json!({"error": "access_denied"}),
            PollOutcome::Denied,
        ),
        (
            "other_by_description",
            json!({"error": "device_flow_disabled", "error_description": "Enable Device Flow"}),
            PollOutcome::Other("Enable Device Flow".to_string()),
        ),
        (
            "other_by_code",
            json!({"error": "incorrect_device_code"}),
            PollOutcome::Other("incorrect_device_code".to_string()),
        ),
    ])
    .await;
}

#[tokio::test]
async fn poll_returns_the_grant_with_whatever_lifetime_github_gave() {
    assert_polls(vec![
        (
            "oauth_app_token",
            json!({"access_token": "ghu_abc123", "token_type": "bearer"}),
            PollOutcome::Connected(grant(None, None)),
        ),
        (
            "github_app_token",
            json!({
                "access_token": "ghu_abc123",
                "expires_in": 28800,
                "refresh_token": "ghr_refresh123",
                "refresh_token_expires_in": 15_811_200,
            }),
            PollOutcome::Connected(grant(Some("ghr_refresh123"), Some(28800))),
        ),
    ])
    .await;
}

#[tokio::test]
async fn an_undecodable_poll_names_the_status_but_never_quotes_the_body() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(TOKEN_PATH))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_string(r#"{"access_token": "gho_secret", "expires_in": "soon"}"#),
        )
        .mount(&server)
        .await;

    let err = flow(&server, "test-client")
        .await
        .poll_once("dc-1")
        .await
        .unwrap_err();

    let DeviceFlowError::UnexpectedResponse(message) = &err else {
        panic!("expected UnexpectedResponse, got {err:?}");
    };
    assert!(message.starts_with("HTTP 200"), "{message}");
    assert!(!message.contains("gho_secret"), "{message}");
    assert!(!message.contains("soon"), "{message}");
}

#[tokio::test]
async fn refresh_exchanges_the_refresh_token_for_a_new_grant() {
    let form = "grant_type=refresh_token&refresh_token=ghr_old";
    let reply =
        json!({"access_token": "ghu_abc123", "refresh_token": "ghr_new", "expires_in": 28800});
    let (_server, flow) = token_endpoint(form, &reply).await;

    let refreshed = flow.refresh("ghr_old").await;

    assert_eq!(refreshed, Ok(grant(Some("ghr_new"), Some(28800))));
}

#[tokio::test]
async fn a_refused_refresh_reports_the_oauth_description_or_a_missing_token() {
    let cases = [
        (
            json!({"error": "bad_refresh_token", "error_description": "The refresh token is expired."}),
            DeviceFlowError::Rejected("The refresh token is expired.".to_string()),
        ),
        (
            json!({"token_type": "bearer"}),
            DeviceFlowError::UnexpectedResponse("no access token".to_string()),
        ),
    ];
    for (reply, expected) in cases {
        let (_server, flow) = token_endpoint("grant_type=refresh_token", &reply).await;
        assert_eq!(flow.refresh("ghr_old").await, Err(expected), "{reply}");
    }
}

#[test]
fn expiry_is_now_plus_the_lifetime_and_saturates_on_an_absurd_one() {
    let now_ms = 1_700_000_000_000;
    assert_eq!(grant(None, None).expires_at_ms(now_ms), None);
    assert_eq!(
        grant(None, Some(28800)).expires_at_ms(now_ms),
        Some(now_ms + 28_800_000)
    );
    assert_eq!(
        grant(None, Some(u64::MAX)).expires_at_ms(now_ms),
        Some(i64::MAX)
    );
    assert_eq!(
        grant(None, Some(9_223_372_036_854_775)).expires_at_ms(now_ms),
        Some(i64::MAX)
    );
}
