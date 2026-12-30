//! The text and QR payload `mainframe pair` prints, and how it polls the
//! daemon for the pairing outcome. Expectations are hardcoded.

use serde_json::json;
use wiremock::matchers::{header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

#[test]
fn renders_the_code_and_expiry_banner() {
    assert_eq!(
        format_pairing_header("ABCD12"),
        "\n  Pairing code: ABCD12\n  Expires in 5 minutes\n"
    );
}

#[test]
fn encodes_the_link_the_phone_scans() {
    assert_eq!(
        pair_link("https://foo.trycloudflare.com", "ABCD12"),
        "mainframe://pair?address=https%3A%2F%2Ffoo.trycloudflare.com&code=ABCD12"
    );
}

#[test]
fn shows_a_code_to_scan_only_for_an_address_the_phone_accepts() {
    let qr = render_qr(&pair_link("https://foo.trycloudflare.com", "ABCD12"));
    for address in [
        "https://foo.trycloudflare.com",
        "https://foo.trycloudflare.com/",
    ] {
        let steps = pairing_steps(Some(address), "ABCD12");
        assert!(steps.contains(&qr), "{steps}");
        assert!(
            steps.ends_with("Address: https://foo.trycloudflare.com"),
            "{steps}"
        );
    }
    for (address, problem) in [
        (
            None,
            "Mainframe doesn't know an HTTPS address for this computer",
        ),
        (
            Some("http://192.168.1.20:31415"),
            "http://192.168.1.20:31415 is not a public HTTPS address",
        ),
        (
            Some("https://localhost:31415"),
            "https://localhost:31415 is not a public HTTPS address",
        ),
        (
            Some("https://127.0.0.1:31415"),
            "https://127.0.0.1:31415 is not a public HTTPS address",
        ),
        (
            Some("https://[::1]"),
            "https://[::1] is not a public HTTPS address",
        ),
        (
            Some("https://example.com/daemon"),
            "https://example.com/daemon is not a public HTTPS address",
        ),
    ] {
        let steps = pairing_steps(address, "ABCD12");
        assert!(
            steps.starts_with(&format!(
                "  {problem}.\n  If you have one, type it with the code"
            )),
            "{steps}"
        );
        assert!(steps.contains("TUNNEL_URL"), "{steps}");
        assert!(!steps.contains('█'), "{steps}");
    }
}

#[test]
fn renders_the_paired_confirmation() {
    let device = PairedDevice {
        id: "dev-1".to_string(),
        name: "Doru's iPhone".to_string(),
    };
    assert_eq!(
        format_device_paired(&device),
        "\n  Device paired: Doru's iPhone (dev-1)\n"
    );
}

#[test]
fn renders_a_square_qr_block() {
    let rendered = render_qr(r#"{"code":"ABCD12","url":"https://example.com"}"#);
    let widths: Vec<usize> = rendered.lines().map(|line| line.chars().count()).collect();
    // Two module rows per line, so a square symbol is about half as tall as wide.
    assert!(widths.len() > 10, "too few lines: {rendered:?}");
    assert!(widths.iter().all(|width| *width == widths[0]));
    assert_eq!(widths.len(), widths[0].div_ceil(2));
}

#[test]
fn reports_a_payload_too_large_for_a_qr_code() {
    let rendered = render_qr(&"x".repeat(8000));
    assert!(
        rendered.starts_with("  (could not render QR code:"),
        "{rendered:?}"
    );
}

#[tokio::test]
async fn presents_the_local_pairing_key_when_requesting_a_code() {
    let server = MockServer::start().await;
    let key = local_pairing_key("owner-secret").unwrap();
    Mock::given(method("POST"))
        .and(path("/api/auth/pair"))
        .and(header(LOCAL_PAIRING_HEADER, key.as_str()))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "success": true,
            "data": { "pairingCode": "K7Q2ZP" },
        })))
        .expect(1)
        .mount(&server)
        .await;
    let client = DaemonClient::with_base_url(server.uri()).unwrap();
    let code = request_pairing_code(&client, Some(key)).await.unwrap();
    assert_eq!(code, "K7Q2ZP");
}

const FAST: Duration = Duration::from_millis(10);
const WINDOW: Duration = Duration::from_secs(5);

fn pair_status_mock(response: ResponseTemplate) -> Mock {
    Mock::given(method("GET"))
        .and(path("/api/auth/pair-status"))
        .and(query_param("code", "AB 12+"))
        .respond_with(response)
}

fn not_paired() -> ResponseTemplate {
    ResponseTemplate::new(200)
        .set_body_json(json!({ "success": true, "data": { "paired": false } }))
}

#[tokio::test]
async fn waits_until_the_device_pairs() {
    let server = MockServer::start().await;
    pair_status_mock(not_paired())
        .up_to_n_times(2)
        .expect(2)
        .mount(&server)
        .await;
    pair_status_mock(ResponseTemplate::new(200).set_body_json(json!({
        "success": true,
        "data": { "paired": true, "deviceId": "dev-1", "deviceName": "iPhone" },
    })))
    .mount(&server)
    .await;
    let client = DaemonClient::with_base_url(server.uri()).unwrap();
    let device = wait_for_pairing(&client, "AB 12+", FAST, WINDOW)
        .await
        .unwrap();
    assert_eq!(
        device,
        PairedDevice {
            id: "dev-1".to_string(),
            name: "iPhone".to_string(),
        }
    );
}

#[tokio::test]
async fn expires_when_no_device_pairs_within_the_window() {
    let server = MockServer::start().await;
    // Expiry must follow unpaired answers, not skip polling altogether.
    pair_status_mock(not_paired())
        .expect(1..)
        .mount(&server)
        .await;
    let client = DaemonClient::with_base_url(server.uri()).unwrap();
    let err = wait_for_pairing(&client, "AB 12+", FAST, Duration::from_millis(50))
        .await
        .unwrap_err();
    assert!(matches!(err, CliError::PairingExpired), "{err}");
}

#[tokio::test]
async fn stops_when_the_daemon_rejects_the_code() {
    let server = MockServer::start().await;
    pair_status_mock(
        ResponseTemplate::new(400)
            .set_body_json(json!({ "success": false, "error": "Invalid code" })),
    )
    .expect(1)
    .mount(&server)
    .await;
    let client = DaemonClient::with_base_url(server.uri()).unwrap();
    let err = wait_for_pairing(&client, "AB 12+", FAST, WINDOW)
        .await
        .unwrap_err();
    assert_eq!(err.to_string(), "Pairing failed: Invalid code");
}
