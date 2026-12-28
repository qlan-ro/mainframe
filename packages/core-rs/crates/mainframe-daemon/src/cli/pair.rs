//! The `mainframe pair` command.
//!
//! Requests a pairing code from the running daemon, prints it (with a QR code when
//! a phone can reach the daemon), then polls `/api/auth/pair-status` until the device pairs
//! or the code's 5-minute window elapses.

use std::net::IpAddr;
use std::time::Duration;

use mainframe_runtime::auth::local_pairing::{LOCAL_PAIRING_HEADER, local_pairing_key};
use qrcode::QrCode;
use qrcode::render::unicode;
use serde::Deserialize;
use serde_json::json;
use url::{Url, form_urlencoded};

use super::CliError;
use super::daemon_client::DaemonClient;

/// How long the daemon keeps a pairing code (`PAIRING_EXPIRY_MS` on the server).
const PAIRING_WINDOW: Duration = Duration::from_secs(5 * 60);
const POLL_INTERVAL: Duration = Duration::from_secs(2);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairingCode {
    pairing_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairStatus {
    paired: bool,
    device_id: Option<String>,
    device_name: Option<String>,
}

/// The device that used the pairing code.
#[derive(Debug, PartialEq, Eq)]
struct PairedDevice {
    id: String,
    name: String,
}

/// `code_only` prints just the code, for the personal worker setup to read
/// over its SSH session.
pub(super) async fn run(code_only: bool) -> Result<(), CliError> {
    let config = mainframe_runtime::config::get_config()?;
    let client = DaemonClient::new(config.port)?;
    let tunnel_url = client.health().await?.tunnel_url;
    let key = mainframe_runtime::config::get_auth_secret()?
        .as_deref()
        .and_then(local_pairing_key);
    let code = request_pairing_code(&client, key).await?;
    if code_only {
        println!("{code}");
        return Ok(());
    }

    println!("{}", format_pairing_header(&code));
    println!("{}", pairing_steps(tunnel_url.as_deref(), &code));
    println!("  Waiting for device to pair...");

    let device = wait_for_pairing(&client, &code, POLL_INTERVAL, PAIRING_WINDOW).await?;
    println!("{}", format_device_paired(&device));
    Ok(())
}

/// `key` lets a daemon that trusts no unauthenticated loopback caller issue
/// the code; a daemon that does ignores it.
async fn request_pairing_code(
    client: &DaemonClient,
    key: Option<String>,
) -> Result<String, CliError> {
    let mut request = client
        .post("/api/auth/pair")
        .json(&json!({ "deviceName": "CLI pairing" }));
    if let Some(key) = key {
        request = request.header(LOCAL_PAIRING_HEADER, key);
    }
    let response: PairingCode = client.api("Pairing", request).await?;
    Ok(response.pairing_code)
}

/// Polls until a device uses `code` or `window` elapses. A poll the daemon
/// does not answer is retried; a poll it rejects ends the wait.
async fn wait_for_pairing(
    client: &DaemonClient,
    code: &str,
    interval: Duration,
    window: Duration,
) -> Result<PairedDevice, CliError> {
    let deadline = tokio::time::Instant::now() + window;
    loop {
        tokio::time::sleep(interval).await;
        if tokio::time::Instant::now() >= deadline {
            return Err(CliError::PairingExpired);
        }
        let request = client.get("/api/auth/pair-status").query(&[("code", code)]);
        match client.api::<PairStatus>("Pairing", request).await {
            Ok(PairStatus {
                paired: true,
                device_id,
                device_name,
            }) => {
                return Ok(PairedDevice {
                    id: device_id.unwrap_or_else(|| "?".to_string()),
                    name: device_name.unwrap_or_else(|| "device".to_string()),
                });
            }
            Ok(_) | Err(CliError::Unreachable { .. }) => {}
            Err(err) => return Err(err),
        }
    }
}

/// The pairing-code banner printed as soon as the daemon issues a code.
fn format_pairing_header(code: &str) -> String {
    format!("\n  Pairing code: {code}\n  Expires in 5 minutes\n")
}

/// The address a phone can reach this daemon on. The app refuses any other form.
fn phone_origin(address: &str) -> Option<String> {
    let url = Url::parse(address).ok()?;
    let local = match url.host_str()? {
        host if host == "localhost" || host.ends_with(".localhost") => true,
        host => host
            .trim_matches(['[', ']'])
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback() || ip.is_unspecified()),
    };
    let bare = url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none()
        && url.username().is_empty()
        && url.password().is_none();
    (url.scheme() == "https" && bare && !local).then(|| url.origin().ascii_serialization())
}

/// The link the Mainframe app opens when it scans the code.
fn pair_link(origin: &str, code: &str) -> String {
    let query = form_urlencoded::Serializer::new(String::new())
        .append_pair("address", origin)
        .append_pair("code", code)
        .finish();
    format!("mainframe://pair?{query}")
}

/// How to use the code on a phone, or what is missing before one can.
fn pairing_steps(address: Option<&str>, code: &str) -> String {
    if let Some(origin) = address.and_then(phone_origin) {
        return format!(
            "  Scan this with the Mainframe app, or type the address and the code:\n\n{}\n\n  Address: {origin}",
            render_qr(&pair_link(&origin, code))
        );
    }
    let problem = match address {
        Some(address) => format!("{address} is not a public HTTPS address"),
        None => "Mainframe doesn't know an HTTPS address for this computer".to_owned(),
    };
    format!(
        "  {problem}.\n  If you have one, type it with the code, or start Mainframe with TUNNEL_URL set to get a QR code.\n  If you don't, turn on remote access in Mainframe's settings.\n"
    )
}

/// The success message printed once the device pairs.
fn format_device_paired(device: &PairedDevice) -> String {
    format!("\n  Device paired: {} ({})\n", device.name, device.id)
}

/// Renders `payload` as a compact terminal QR code, two module rows per line.
fn render_qr(payload: &str) -> String {
    match QrCode::new(payload.as_bytes()) {
        Ok(code) => code.render::<unicode::Dense1x2>().quiet_zone(true).build(),
        Err(err) => format!("  (could not render QR code: {err})"),
    }
}

#[cfg(test)]
#[path = "pair_tests.rs"]
mod tests;
