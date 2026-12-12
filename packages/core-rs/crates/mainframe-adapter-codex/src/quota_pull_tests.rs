use super::*;
use crate::types::Account;
use mainframe_types::adapter::{ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};
use serde_json::{Value, json};

const NOW: i64 = 1_752_818_400_000; // 2026-07-18T06:00:00Z

/// Pulls over an app-server whose `account/read` answers with `email`, or fails.
async fn pull(limits: Value, email: Option<&'static str>) -> Result<ProviderQuota, AdapterError> {
    let run_rate_limits: Box<RunRateLimits> = Box::new(move || {
        let limits = serde_json::from_value(limits.clone()).unwrap();
        Box::pin(async { Ok(limits) })
    });
    let read_account: Box<ReadAccount> = Box::new(move || {
        let unreachable = || AdapterError::Message("app-server unreachable".into());
        let account = email.ok_or_else(unreachable).map(|email| {
            Some(Account::Chatgpt {
                email: Some(email.into()),
                plan_type: Some("plus".into()),
            })
        });
        Box::pin(async { account })
    });
    pull_codex_quota(PullCodexQuotaDeps {
        run_rate_limits: &run_rate_limits,
        read_account: &read_account,
        now: NOW,
    })
    .await
}

#[tokio::test]
async fn a_pull_reads_the_plans_windows_by_their_duration() {
    let raw = |used: i64, mins: Option<i64>, resets: Option<i64>| json!({"usedPercent":used,"windowDurationMins":mins,"resetsAt":resets});
    let bucket = |id: &str, primary: Value, secondary: Value| json!({"limitId":id,"limitName":null,"primary":primary,"secondary":secondary});
    let plan = |primary: Value, secondary: Value| json!({"rateLimits": bucket("codex", primary, secondary)});
    let window = |kind, used_percent, resets_at| {
        Some(QuotaWindow {
            kind,
            used_percent,
            resets_at,
            observed_at: Some(NOW),
            label: None,
        })
    };
    let (session, weekly) = (QuotaWindowKind::Session, QuotaWindowKind::Weekly);
    let at = Some(1_784_800_000);
    let at_ms = Some(1_784_800_000_000);
    let premium = bucket("premium", raw(90, Some(10080), at), Value::Null);
    let codex = bucket("codex", raw(17, Some(10080), at), Value::Null);
    for (name, limits, expected) in [
        (
            "both windows",
            plan(raw(41, Some(300), at), raw(12, Some(10080), at)),
            Some((window(session, 41.0, at_ms), window(weekly, 12.0, at_ms))),
        ),
        (
            "no reset time",
            plan(raw(19, Some(300), None), Value::Null),
            Some((window(session, 19.0, None), None)),
        ),
        (
            "the plan's bucket among several",
            json!({"rateLimits":premium,"rateLimitsByLimitId":{"premium":premium,"codex":codex}}),
            Some((None, window(weekly, 17.0, at_ms))),
        ),
        // Nothing recognized fails the read, so the last known quota survives.
        (
            "unknown duration",
            plan(raw(19, Some(60), at), Value::Null),
            None,
        ),
        ("no duration", plan(raw(19, None, at), Value::Null), None),
        ("no windows", plan(Value::Null, Value::Null), None),
    ] {
        let expected = expected.map(|(session, weekly)| ProviderQuota {
            status: ProviderQuotaStatus::Ok,
            observed_at: NOW,
            session,
            weekly,
            model_windows: Vec::new(),
            account_identity: Some("a@b.com".into()),
        });
        let quota = pull(limits, Some("a@b.com")).await;
        assert_eq!(quota.ok(), expected, "{name}");
    }
}

#[tokio::test]
async fn a_failed_account_read_marks_the_identity_transient_without_failing_the_pull() {
    let weekly = json!({"usedPercent":22,"windowDurationMins":10080});
    let quota = pull(json!({"rateLimits":{"primary":weekly}}), None).await;
    assert_eq!(
        quota.unwrap().account_identity.as_deref(),
        Some("transient:identity-read-failed")
    );
}
