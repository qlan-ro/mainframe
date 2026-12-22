use crate::{AdapterError, BoxFuture, ResolvedPath, Result};
use mainframe_adapter_api::QuotaSource;
use mainframe_runtime::process::{cli_command, run_captured_limited};
use mainframe_types::adapter::{ProviderQuota, ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};
use serde_json::Value;
use std::time::Duration;

pub(super) struct Source;

impl QuotaSource for Source {
    fn identity(&self) -> BoxFuture<'_, Option<String>> {
        Box::pin(async { None })
    }

    fn pull(&self, binary: String, path: String) -> BoxFuture<'_, Result<ProviderQuota>> {
        Box::pin(async move {
            let mut cmd = cli_command(&binary, &ResolvedPath::from_value(path));
            cmd.args(["usage", "--json"]);
            let output = run_captured_limited(cmd, Some(Duration::from_secs(15)), 1024 * 1024)
                .await
                .map_err(|_| unavailable())?;
            if !output.status.success() {
                return Err(unavailable());
            }
            let data = serde_json::from_slice(&output.stdout).map_err(|_| unavailable())?;
            parse(&data, mainframe_types::time::now_ms()).ok_or_else(unavailable)
        })
    }
}

fn unavailable() -> AdapterError {
    AdapterError::Unavailable("Could not read Google Antigravity usage.")
}

fn parse(data: &Value, now: i64) -> Option<ProviderQuota> {
    let groups = data.pointer("/command/data/groups")?.as_array()?;
    let mut quota = ProviderQuota {
        status: ProviderQuotaStatus::Ok,
        observed_at: now,
        session: None,
        weekly: None,
        model_windows: Vec::new(),
        account_identity: None,
    };
    let mut secondary_session = None;
    let mut secondary_week = None;
    for group in groups {
        for bucket in group["buckets"].as_array()? {
            let (slot, kind, label) = match (bucket["id"].as_str()?, bucket["window"].as_str()?) {
                ("gemini-5h", "5h") => (&mut quota.session, QuotaWindowKind::Session, "Gemini"),
                ("gemini-weekly", "weekly") => {
                    (&mut quota.weekly, QuotaWindowKind::Weekly, "Gemini")
                }
                ("3p-5h", "5h") => (
                    &mut secondary_session,
                    QuotaWindowKind::Session,
                    "Claude & GPT",
                ),
                ("3p-weekly", "weekly") => (
                    &mut secondary_week,
                    QuotaWindowKind::WeeklyModel,
                    "Claude & GPT",
                ),
                ("gemini-5h" | "gemini-weekly" | "3p-5h" | "3p-weekly", _) => return None,
                _ => continue,
            };
            if slot.is_some() {
                return None;
            }
            *slot = Some(window(bucket, kind, label, now)?);
        }
    }
    quota.model_windows.extend(secondary_session);
    quota.model_windows.extend(secondary_week);
    (quota.session.is_some() || quota.weekly.is_some() || !quota.model_windows.is_empty())
        .then_some(quota)
}

fn window(bucket: &Value, kind: QuotaWindowKind, label: &str, now: i64) -> Option<QuotaWindow> {
    let remaining = bucket["remaining_fraction"].as_f64()?;
    if !(0.0..=1.0).contains(&remaining) {
        return None;
    }
    let resets_at = match &bucket["reset_time"] {
        Value::Null => None,
        time => Some(
            chrono::DateTime::parse_from_rfc3339(time.as_str()?)
                .ok()?
                .timestamp_millis(),
        ),
    };
    Some(QuotaWindow {
        kind,
        used_percent: (1.0 - remaining) * 100.0,
        resets_at,
        observed_at: Some(now),
        label: Some(label.into()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_incomplete_or_invalid_limits_instead_of_replacing_last_known_usage() {
        let good = json!({"id":"gemini-5h","window":"5h","remaining_fraction":0.2});
        for bad in [
            json!({"id":"3p-weekly","window":"weekly"}),
            json!({"id":"3p-weekly","window":"weekly","remaining_fraction":1.1}),
            json!({"id":"3p-weekly","window":"weekly","remaining_fraction":-0.1}),
            json!({"id":"3p-weekly","window":"weekly","remaining_fraction":0,"reset_time":"invalid"}),
            good.clone(),
        ] {
            let response = json!({"command":{"data":{"groups":[{"buckets":[good,bad]}]}}});
            assert!(parse(&response, 1).is_none());
        }
        assert!(parse(&json!({"command":{"data":{"groups":[]}}}), 1).is_none());
        let malformed = json!({"command":{"data":{"groups":[{"buckets":[good]},{}]}}});
        assert!(parse(&malformed, 1).is_none());
    }
}
