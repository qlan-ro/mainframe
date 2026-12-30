//! Asks this Mac's daemon whether Computer Use is on. The daemon owns the
//! setting, and any client may change it.

use std::time::Duration;

use serde::Deserialize;

const TIMEOUT: Duration = Duration::from_secs(2);

pub(super) struct Daemon {
    url: String,
    agent: ureq::Agent,
}

#[derive(Deserialize)]
struct Answer {
    data: Host,
}

/// Mirrors `ComputerHost` in `packages/types/src/computer.ts`.
#[derive(Deserialize)]
struct Host {
    supported: bool,
    state: State,
}

#[derive(Deserialize)]
struct State {
    state: String,
}

impl Host {
    fn wants_helper(&self) -> bool {
        self.supported && self.state.state != "off"
    }
}

impl Daemon {
    pub(super) fn new(port: u16) -> Self {
        Self {
            url: format!("http://127.0.0.1:{port}/api/computer"),
            agent: ureq::Agent::config_builder()
                .proxy(None)
                .timeout_global(Some(TIMEOUT))
                .build()
                .new_agent(),
        }
    }

    /// `None` while a daemon that should answer doesn't.
    pub(super) fn wants_helper(&self) -> Option<bool> {
        let runs = crate::DAEMON
            .get()
            .is_some_and(|daemon| daemon.pid().is_some());
        if !runs {
            return Some(false);
        }
        let answer = self.agent.get(&self.url).call();
        let body = answer.and_then(|mut answer| answer.body_mut().read_to_string());
        match body {
            Ok(body) => wanted_by(&body),
            Err(error) => {
                tracing::debug!(%error, "the daemon did not say whether Computer Use is on");
                None
            }
        }
    }
}

fn wanted_by(body: &str) -> Option<bool> {
    serde_json::from_str::<Answer>(body)
        .inspect_err(|error| tracing::warn!(%error, "unexpected answer about Computer Use"))
        .ok()
        .map(|answer| answer.data.wants_helper())
}

#[cfg(test)]
mod tests {
    use super::wanted_by;

    #[test]
    fn the_helper_is_wanted_in_every_state_but_off() {
        let answer = |supported: bool, state: &str| {
            wanted_by(&format!(
                r#"{{"success":true,"data":{{"supported":{supported},"state":{state}}}}}"#
            ))
        };
        assert_eq!(answer(true, r#"{"state":"off"}"#), Some(false));
        assert_eq!(answer(true, r#"{"state":"helperMissing"}"#), Some(true));
        let missing = r#"{"state":"permissionMissing","missing":["accessibility"]}"#;
        assert_eq!(answer(true, missing), Some(true));
        assert_eq!(answer(false, r#"{"state":"helperMissing"}"#), Some(false));
        assert_eq!(wanted_by("<html>"), None);
    }
}
