use super::sigterm_then_kill;
use crate::identity::{InspectionError, ProcessIdentity};
use crate::lsof::{LsofError, lsof_writers};

pub(in crate::kill) enum SignalFailure {
    NoWriter,
    Probe(LsofError),
    Survivors(Vec<u32>),
    SignalFailed(String),
}

pub(in crate::kill) async fn writer_identities(
    process: &crate::process::ProcessDeps,
    writers: Vec<u32>,
    tracked: Option<&ProcessIdentity>,
) -> Vec<(u32, Result<ProcessIdentity, InspectionError>)> {
    let mut identities = Vec::with_capacity(writers.len());
    for pid in writers {
        if pid == std::process::id() {
            continue;
        }
        let identity = match process.inspect(pid).await {
            Ok(Some(info)) => select_identity(info.identity, tracked),
            Ok(None) => continue,
            Err(error) => Err(error),
        };
        match identity {
            Ok(Some(identity)) => identities.push((pid, Ok(identity))),
            Ok(None) => {}
            Err(error) => identities.push((pid, Err(error))),
        }
    }
    identities
}

fn select_identity(
    observed: ProcessIdentity,
    tracked: Option<&ProcessIdentity>,
) -> Result<Option<ProcessIdentity>, InspectionError> {
    if let Some(prior) = tracked.filter(|prior| prior.pid == observed.pid) {
        return Ok(prior.verify(&observed)?.then(|| prior.clone()));
    }
    if observed.is_precise() {
        Ok(Some(observed))
    } else {
        Err(InspectionError)
    }
}

pub(in crate::kill) async fn signal_writers(
    process: &crate::process::ProcessDeps,
    output_path: &str,
    tracked: Option<&ProcessIdentity>,
) -> Result<Option<String>, SignalFailure> {
    let writers = lsof_writers(process, output_path)
        .await
        .map_err(SignalFailure::Probe)?;
    if writers.is_empty() {
        return Err(SignalFailure::NoWriter);
    }
    let mut failed = None;
    let mut warnings = Vec::new();
    for (pid, identity) in writer_identities(process, writers, tracked).await {
        let identity = match identity {
            Ok(identity) => identity,
            Err(error) => {
                failed = Some(format!("pid {pid}: {error}"));
                continue;
            }
        };
        let result = sigterm_then_kill(process, &identity).await;
        if let Some(error) = result.error {
            tracing::warn!(pid, %error, "signal failed for one pid");
            if result.ok {
                warnings.push(error);
            } else {
                failed = Some(error);
            }
        }
    }
    if let Some(error) = failed {
        return Err(SignalFailure::SignalFailed(error));
    }
    let survivors = lsof_writers(process, output_path)
        .await
        .map_err(SignalFailure::Probe)?;
    if survivors.is_empty() {
        Ok((!warnings.is_empty()).then(|| warnings.join("; ")))
    } else {
        Err(SignalFailure::Survivors(survivors))
    }
}
