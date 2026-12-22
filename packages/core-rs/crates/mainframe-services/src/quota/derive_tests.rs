//! Pure quota derivation: window trust, provider status and pull-failure backoff.

use mainframe_types::adapter::{ProviderQuota, ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};

use super::backoff::handle_pull_failure;
use super::constants::{SESSION_WINDOW_DURATION_MS, WEEKLY_WINDOW_DURATION_MS};
use super::status::derive_provider_status;
use super::window_lifecycle::{effective_reset_at, is_window_trusted};

const NOW: i64 = 1_720_000_000_000;

fn win(kind: QuotaWindowKind, resets_at: Option<i64>, observed_at: Option<i64>) -> QuotaWindow {
    QuotaWindow {
        kind,
        used_percent: 40.0,
        resets_at,
        observed_at,
        label: (kind == QuotaWindowKind::WeeklyModel).then(|| "opus".to_string()),
    }
}

fn quota(
    session: Option<QuotaWindow>,
    weekly: Option<QuotaWindow>,
    model: Vec<QuotaWindow>,
) -> ProviderQuota {
    ProviderQuota {
        status: ProviderQuotaStatus::Ok,
        session,
        weekly,
        model_windows: model,
        observed_at: NOW - 5_000,
        account_identity: None,
    }
}

#[test]
fn a_window_is_trusted_until_its_reset_or_synthesized_ceiling() {
    use QuotaWindowKind::{Session, Weekly};
    // (case, window, blob observed_at, expected effective reset)
    let cases = [
        (
            "explicit resetsAt",
            win(Session, Some(5_000), None),
            1_000,
            5_000,
        ),
        (
            "session ceiling",
            win(Session, None, None),
            1_000,
            1_000 + SESSION_WINDOW_DURATION_MS,
        ),
        (
            "weekly ceiling",
            win(Weekly, None, None),
            1_000,
            1_000 + WEEKLY_WINDOW_DURATION_MS,
        ),
        (
            "own observedAt anchor",
            win(Session, None, Some(2_000)),
            9_000,
            2_000 + SESSION_WINDOW_DURATION_MS,
        ),
        (
            "corrupt observedAt saturates",
            win(Session, None, Some(i64::MAX)),
            0,
            i64::MAX,
        ),
    ];
    for (name, window, observed_at, reset) in cases {
        assert_eq!(effective_reset_at(&window, observed_at), reset, "{name}");
        assert!(
            is_window_trusted(&window, observed_at, reset - 1),
            "{name}: before reset"
        );
        assert!(
            !is_window_trusted(&window, observed_at, reset),
            "{name}: at reset"
        );
    }
}

#[test]
fn status_fails_closed_without_a_trusted_window() {
    use QuotaWindowKind::{Session, Weekly, WeeklyModel};
    let expired = |kind| win(kind, Some(NOW - 1), None);
    let cases = [
        (
            "no windows",
            quota(None, None, vec![]),
            ProviderQuotaStatus::Unknown,
        ),
        (
            "all expired",
            quota(Some(expired(Session)), Some(expired(Weekly)), vec![]),
            ProviderQuotaStatus::Unknown,
        ),
        (
            "only model expired",
            quota(None, None, vec![expired(WeeklyModel)]),
            ProviderQuotaStatus::Unknown,
        ),
        (
            "one still trusted",
            quota(
                Some(expired(Session)),
                Some(win(Weekly, Some(NOW + 1_000), None)),
                vec![],
            ),
            ProviderQuotaStatus::Ok,
        ),
    ];
    for (name, q, expected) in cases {
        assert_eq!(derive_provider_status(&q, NOW), expected, "{name}");
    }
}

#[test]
fn a_pull_failure_keeps_last_known_windows_and_rederives_status() {
    let cold = ProviderQuota {
        status: ProviderQuotaStatus::Unknown,
        observed_at: NOW,
        ..quota(None, None, vec![])
    };
    assert_eq!(handle_pull_failure(None, NOW), cold);
    for (name, resets_at, status) in [
        ("trusted", NOW + 10_000, ProviderQuotaStatus::Ok),
        ("expired", NOW - 1, ProviderQuotaStatus::Unknown),
    ] {
        let prior = quota(
            Some(win(QuotaWindowKind::Session, Some(resets_at), None)),
            None,
            vec![],
        );
        let result = handle_pull_failure(Some(&prior), NOW);
        assert_eq!(result, ProviderQuota { status, ..prior }, "{name}");
    }
}
