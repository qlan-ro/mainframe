//! `format_status_report`/`format_devices` render the exact text `mainframe
//! status` prints; expectations are hardcoded, not recomputed from the
//! functions under test.

use super::*;

fn device(name: &str, id: &str, last_seen: Option<&str>) -> Device {
    Device {
        device_id: id.to_string(),
        device_name: name.to_string(),
        created_at: "2026-07-01T00:00:00Z".to_string(),
        last_seen: last_seen.map(str::to_string),
    }
}

mod format_status_report_tests {
    use super::*;

    fn health(tunnel_url: Option<&str>) -> Health {
        Health {
            status: "ok".to_string(),
            version: "2.3.1".to_string(),
            tunnel_url: tunnel_url.map(str::to_string),
        }
    }

    #[test]
    fn renders_the_health_block() {
        assert_eq!(
            format_status_report(
                &health(Some("https://foo.trycloudflare.com")),
                31415,
                "/home/user/.mainframe"
            ),
            "\n  Mainframe Daemon\n  Status:     ok\n  Version:    2.3.1\n  Port:       31415\n  Tunnel:     https://foo.trycloudflare.com\n  Data dir:   /home/user/.mainframe"
        );
    }

    #[test]
    fn reports_an_inactive_tunnel() {
        assert!(
            format_status_report(&health(None), 31415, "/home/user/.mainframe")
                .contains("\n  Tunnel:     not active\n")
        );
    }
}

mod format_devices_tests {
    use super::*;

    #[test]
    fn reports_none_for_an_empty_device_list() {
        assert_eq!(format_devices(&[]), "\n  Paired devices: none");
    }

    #[test]
    fn lists_each_paired_device_with_its_id_and_last_seen() {
        let devices = [
            device("Doru's iPhone", "dev-1", Some("2026-07-20T10:00:00Z")),
            device("iPad", "dev-2", None),
        ];
        assert_eq!(
            format_devices(&devices),
            "\n  Paired devices:\n    - Doru's iPhone (dev-1) — last seen: 2026-07-20T10:00:00Z\n    - iPad (dev-2) — last seen: never"
        );
    }
}

mod fetch_devices_tests {
    use serde_json::json;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn devices_route(response: ResponseTemplate) -> MockServer {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/auth/devices"))
            .respond_with(response)
            .mount(&server)
            .await;
        server
    }

    #[tokio::test]
    async fn reads_the_device_rows_the_daemon_lists() {
        let server = devices_route(ResponseTemplate::new(200).set_body_json(json!({
            "success": true,
            "data": [{
                "deviceId": "dev-1",
                "deviceName": "iPhone",
                "createdAt": "2026-07-01T00:00:00Z",
                "lastSeen": null,
                "authEpoch": 3,
            }],
        })))
        .await;
        let client = DaemonClient::with_base_url(server.uri()).unwrap();
        assert_eq!(
            fetch_devices(&client).await.unwrap(),
            [device("iPhone", "dev-1", None)]
        );
    }

    #[tokio::test]
    async fn a_failed_listing_is_an_error_not_an_empty_list() {
        let server = devices_route(
            ResponseTemplate::new(500)
                .set_body_json(json!({ "success": false, "error": "Internal server error" })),
        )
        .await;
        let client = DaemonClient::with_base_url(server.uri()).unwrap();
        assert_eq!(
            fetch_devices(&client).await.unwrap_err().to_string(),
            "Device list failed: Internal server error"
        );
    }
}
