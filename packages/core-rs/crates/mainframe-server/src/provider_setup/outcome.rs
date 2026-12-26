//! How a step ended, in plain words.

use mainframe_types::provider_setup::{ProviderSetupRun, ProviderSetupState};

use super::plan::Plan;
use crate::cli_update::run::{RunOutcome, looks_like_permission_failure};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Ended {
    Succeeded,
    Cancelled,
    Failed(String),
}

impl Ended {
    pub(super) fn settle(self, run: &mut ProviderSetupRun, now: i64) {
        run.finished_at = Some(now);
        run.sign_in_url = None;
        (run.state, run.error) = match self {
            Self::Succeeded => (ProviderSetupState::Succeeded, None),
            Self::Cancelled => (ProviderSetupState::Cancelled, None),
            Self::Failed(error) => (ProviderSetupState::Failed, Some(error)),
        };
    }
}

fn failed(text: String) -> Ended {
    Ended::Failed(text)
}

pub(super) fn no_folder(plan: &Plan) -> Ended {
    let name = plan.name;
    failed(format!(
        "Couldn't save the {name} installer. Check that your disk isn't full."
    ))
}

pub(super) fn not_downloaded(plan: &Plan, outcome: &RunOutcome) -> Ended {
    let name = plan.name;
    match outcome {
        RunOutcome::Cancelled => Ended::Cancelled,
        RunOutcome::SpawnFailed(_) => failed(format!(
            "Couldn't download the {name} installer: this computer has no curl."
        )),
        _ => failed(format!(
            "Couldn't download the {name} installer. Check your internet connection and try again."
        )),
    }
}

pub(super) fn not_installed(plan: &Plan, outcome: &RunOutcome, output: &str) -> Ended {
    let name = plan.name;
    match outcome {
        RunOutcome::Cancelled => Ended::Cancelled,
        RunOutcome::TimedOut => failed(format!(
            "The {name} installer took longer than 10 minutes, so Mainframe stopped it."
        )),
        _ if looks_like_permission_failure(output) => failed(format!(
            "The {name} installer isn't allowed to write to a folder it needs."
        )),
        _ => failed(format!(
            "The {name} installer stopped before it was finished."
        )),
    }
}

pub(super) fn not_found(plan: &Plan) -> Ended {
    let name = plan.name;
    failed(format!(
        "The {name} installer finished, but Mainframe can't find {name}. Set its path in Settings."
    ))
}

pub(super) fn missing(plan: &Plan) -> Ended {
    failed(format!("{} isn't installed on this computer.", plan.name))
}

pub(super) fn not_signed_in(plan: &Plan, outcome: &RunOutcome) -> Ended {
    let name = plan.name;
    match outcome {
        RunOutcome::Cancelled => Ended::Cancelled,
        RunOutcome::TimedOut => failed(format!(
            "The {name} sign-in wasn't finished within 10 minutes, so Mainframe closed it."
        )),
        _ => failed(format!(
            "The {name} sign-in ended before you were signed in. Try again."
        )),
    }
}
