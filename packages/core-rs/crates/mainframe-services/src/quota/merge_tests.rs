use super::*;
use mainframe_types::adapter::QuotaWindowKind;

const NOW: i64 = 1_720_000_000_000;

fn win(
    kind: QuotaWindowKind,
    used_percent: f64,
    resets_at: i64,
    label: Option<&str>,
) -> QuotaWindow {
    QuotaWindow {
        kind,
        used_percent,
        resets_at: Some(resets_at),
        observed_at: None,
        label: label.map(str::to_string),
    }
}

fn model(label: &str, used_percent: f64) -> QuotaWindow {
    win(
        QuotaWindowKind::WeeklyModel,
        used_percent,
        NOW + 10_000,
        Some(label),
    )
}

fn blob(
    status: ProviderQuotaStatus,
    session: Option<QuotaWindow>,
    weekly: Option<QuotaWindow>,
    model_windows: Vec<QuotaWindow>,
    account_identity: Option<&str>,
) -> ProviderQuota {
    ProviderQuota {
        status,
        session,
        weekly,
        model_windows,
        observed_at: NOW,
        account_identity: account_identity.map(str::to_string),
    }
}

/// Sparse merge: every omitted field keeps the prior value, model windows
/// upsert by label, and status is re-derived from the merged windows.
#[test]
fn sparse_merge_keeps_omitted_fields_and_upserts_model_windows_by_label() {
    use ProviderQuotaStatus::{Ok, Unknown};
    let session = win(QuotaWindowKind::Session, 10.0, NOW + 10_000, None);
    let weekly = win(QuotaWindowKind::Weekly, 20.0, NOW + 10_000, None);
    let new_weekly = win(QuotaWindowKind::Weekly, 25.0, NOW + 20_000, None);
    let expired = win(QuotaWindowKind::Session, 10.0, NOW - 1, None);
    let current = blob(
        Ok,
        Some(session.clone()),
        Some(weekly),
        vec![model("opus", 30.0), model("sonnet", 40.0)],
        Some("user-a"),
    );
    let prior = ProviderQuota {
        observed_at: NOW - 1_000,
        ..current.clone()
    };
    let at_now = |update: ProviderQuotaUpdate| ProviderQuotaUpdate {
        observed_at: NOW,
        ..update
    };
    let cases = [
        (
            "empty update keeps everything",
            Some(prior.clone()),
            at_now(ProviderQuotaUpdate::default()),
            current.clone(),
        ),
        (
            "upsert, append and replace weekly",
            Some(prior.clone()),
            at_now(ProviderQuotaUpdate {
                weekly: Some(new_weekly.clone()),
                model_windows: Some(vec![model("opus", 88.0), model("haiku", 5.0)]),
                ..Default::default()
            }),
            blob(
                Ok,
                Some(session.clone()),
                Some(new_weekly),
                vec![
                    model("opus", 88.0),
                    model("sonnet", 40.0),
                    model("haiku", 5.0),
                ],
                Some("user-a"),
            ),
        ),
        (
            "new identity overwrites",
            Some(prior.clone()),
            at_now(ProviderQuotaUpdate {
                account_identity: Some("user-b".into()),
                ..Default::default()
            }),
            ProviderQuota {
                account_identity: Some("user-b".into()),
                ..current
            },
        ),
        (
            "no prior state",
            None,
            at_now(ProviderQuotaUpdate {
                session: Some(session.clone()),
                ..Default::default()
            }),
            blob(Ok, Some(session), None, vec![], None),
        ),
        (
            "all merged windows expired",
            Some(blob(Ok, Some(expired.clone()), None, vec![], None)),
            at_now(ProviderQuotaUpdate::default()),
            blob(Unknown, Some(expired), None, vec![], None),
        ),
    ];
    for (name, prior, update, expected) in cases {
        assert_eq!(
            merge_provider_quota(prior.as_ref(), update, NOW),
            expected,
            "{name}"
        );
    }
}
