//! The `mainframe status` command.
//!
//! Prints the running daemon's health (status/version/port/tunnel/data dir) and
//! the list of paired devices.

use mainframe_types::device::Device;

use super::CliError;
use super::daemon_client::{DaemonClient, Health};

pub(super) async fn run() -> Result<(), CliError> {
    let config = mainframe_runtime::config::get_config()?;
    let client = DaemonClient::new(config.port)?;
    let health = client.health().await?;
    println!(
        "{}",
        format_status_report(&health, config.port, &config.data_dir)
    );

    match fetch_devices(&client).await {
        Ok(devices) => println!("{}", format_devices(&devices)),
        Err(err) => println!("\n  Could not fetch the device list: {err}"),
    }
    println!();
    Ok(())
}

async fn fetch_devices(client: &DaemonClient) -> Result<Vec<Device>, CliError> {
    client
        .api("Device list", client.get("/api/auth/devices"))
        .await
}

/// The health block printed above the device list.
fn format_status_report(health: &Health, port: u16, data_dir: &str) -> String {
    let Health {
        status,
        version,
        tunnel_url,
    } = health;
    let tunnel = tunnel_url.as_deref().unwrap_or("not active");
    format!(
        "\n  Mainframe Daemon\n  Status:     {status}\n  Version:    {version}\n  Port:       {port}\n  Tunnel:     {tunnel}\n  Data dir:   {data_dir}"
    )
}

/// The paired-device list printed after the health block.
fn format_devices(devices: &[Device]) -> String {
    if devices.is_empty() {
        return "\n  Paired devices: none".to_string();
    }
    let mut lines = vec!["\n  Paired devices:".to_string()];
    for device in devices {
        let seen = device.last_seen.as_deref().unwrap_or("never");
        lines.push(format!(
            "    - {} ({}) — last seen: {seen}",
            device.device_name, device.device_id
        ));
    }
    lines.join("\n")
}

#[cfg(test)]
#[path = "status_tests.rs"]
mod tests;
