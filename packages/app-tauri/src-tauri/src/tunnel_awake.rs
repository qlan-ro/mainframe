use objc2_foundation::{ns_string, NSUserDefaults};
use std::time::Duration;
use tokio::process::{Child, Command};
use tokio::sync::watch;

pub(crate) struct Preference(watch::Sender<bool>);

impl Preference {
    pub(crate) fn update(&self, enabled: Option<bool>) -> bool {
        if let Some(enabled) = enabled {
            NSUserDefaults::standardUserDefaults()
                .setBool_forKey(enabled, ns_string!("KeepAwakeForTunnel"));
            self.0.send_replace(enabled);
        }
        *self.0.borrow()
    }
}

pub(crate) fn start(port: u16) -> Preference {
    let saved = NSUserDefaults::standardUserDefaults().boolForKey(ns_string!("KeepAwakeForTunnel"));
    let (sender, receiver) = watch::channel(saved);
    tauri::async_runtime::spawn(monitor(port, receiver));
    Preference(sender)
}

async fn monitor(port: u16, mut enabled: watch::Receiver<bool>) {
    while enabled.wait_for(|on| *on).await.is_ok() {
        tokio::select! {
            _ = enabled.changed() => (),
            _ = hold_while_live(port) => (),
        }
    }
}

async fn hold_while_live(port: u16) {
    let mut child: Option<Child> = None;
    loop {
        let live = tokio::task::spawn_blocking(move || tunnel_live(port))
            .await
            .unwrap_or(false);
        if !live {
            child = None;
        } else if !child
            .as_mut()
            .is_some_and(|c| matches!(c.try_wait(), Ok(None)))
        {
            child = prevent_sleep();
        }
        tokio::time::sleep(Duration::from_secs(15)).await;
    }
}

fn tunnel_live(port: u16) -> bool {
    if !crate::DAEMON.answers_on(port) {
        return false;
    }
    let agent = ureq::Agent::config_builder()
        .max_redirects(0)
        .proxy(None)
        .timeout_global(Some(Duration::from_secs(8)))
        .build()
        .new_agent();
    let url = format!("http://127.0.0.1:{port}/api/tunnel/status");
    let Ok(mut response) = agent.get(&url).call() else {
        return false;
    };
    let Ok(body) = response.body_mut().read_to_vec() else {
        return false;
    };
    live_status(&body)
}

fn live_status(body: &[u8]) -> bool {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(body) else {
        return false;
    };
    value["success"] == true
        && value["data"]["running"] == true
        && value["data"]["verified"] == true
}

fn prevent_sleep() -> Option<Child> {
    // -s applies only on AC, and -w releases the assertion even if the shell crashes.
    match Command::new("/usr/bin/caffeinate")
        .args(["-s", "-w", &std::process::id().to_string()])
        .kill_on_drop(true)
        .spawn()
    {
        Ok(child) => Some(child),
        Err(error) => {
            tracing::warn!(%error, "Could not keep this Mac awake");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::live_status;

    #[test]
    fn only_a_running_verified_tunnel_keeps_the_mac_awake() {
        assert!(live_status(
            br#"{"success":true,"data":{"running":true,"verified":true}}"#
        ));
        assert!(!live_status(
            br#"{"success":true,"data":{"running":false,"verified":true}}"#
        ));
        assert!(!live_status(
            br#"{"success":true,"data":{"running":true,"verified":false}}"#
        ));
        assert!(!live_status(br#"{"success":false}"#));
        assert!(!live_status(b""));
    }
}
