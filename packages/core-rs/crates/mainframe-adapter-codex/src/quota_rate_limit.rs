//! Normalizes an `account/rateLimits/updated` (or `.../read`) snapshot into a
//! `ProviderQuota`. Each window is keyed by `windowDurationMins` (300=session,
//! 10080=weekly), never by its `primary`/`secondary` slot; an absent or
//! unrecognized window is dropped, not zeroed.
//!
//! Codex meters several buckets (`codex`, `premium`, …); only the `codex` bucket
//! is the plan quota. Its snapshots always carry the plan's whole window set
//! (5h + weekly, or weekly alone), so a recognized one replaces the stored
//! windows: a window Codex stops reporting disappears instead of lingering.

use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::{ProviderQuota, ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};

use crate::types::{AccountRateLimitsUpdatedParams, RateLimitSnapshot, RateLimitWindow};

/// The metered bucket that carries the plan quota.
pub(crate) const PLAN_LIMIT_ID: &str = "codex";

/// Whether a snapshot belongs to the plan bucket. An untagged snapshot predates
/// multi-bucket metering and is the plan bucket.
#[must_use]
pub(crate) fn is_plan_bucket(snapshot: &RateLimitSnapshot) -> bool {
    snapshot
        .limit_id
        .as_deref()
        .is_none_or(|id| id == PLAN_LIMIT_ID)
}

fn kind_by_duration_mins(mins: i64) -> Option<QuotaWindowKind> {
    match mins {
        300 => Some(QuotaWindowKind::Session),
        10080 => Some(QuotaWindowKind::Weekly),
        _ => None,
    }
}

pub(crate) fn normalize_rate_limit_snapshot(
    snapshot: &RateLimitSnapshot,
    now: i64,
) -> ProviderQuota {
    let mut quota = ProviderQuota {
        status: ProviderQuotaStatus::Ok,
        observed_at: now,
        session: None,
        weekly: None,
        model_windows: Vec::new(),
        account_identity: None,
    };

    for raw in [&snapshot.primary, &snapshot.secondary] {
        let Some((kind, window)) = map_window(raw.as_ref(), now) else {
            continue;
        };
        match kind {
            QuotaWindowKind::Session => quota.session = Some(window),
            QuotaWindowKind::Weekly => quota.weekly = Some(window),
            // Codex never maps to this Claude-only kind; kind_by_duration_mins never returns it.
            QuotaWindowKind::WeeklyModel => {
                unreachable!("codex windows only map to session/weekly")
            }
        }
    }

    quota
}

fn map_window(
    window: Option<&RateLimitWindow>,
    now: i64,
) -> Option<(QuotaWindowKind, QuotaWindow)> {
    let window = window?;
    let kind = window.window_duration_mins.and_then(kind_by_duration_mins);
    let Some(kind) = kind else {
        tracing::warn!(
            window_duration_mins = ?window.window_duration_mins,
            "unrecognized window duration, dropping window"
        );
        return None;
    };
    Some((
        kind,
        QuotaWindow {
            kind,
            used_percent: window.used_percent,
            resets_at: window.resets_at.map(|secs| secs * 1000),
            observed_at: Some(now),
            label: None,
        },
    ))
}

/// Whether a normalized snapshot recognized at least one window. Zero recognized
/// windows (an all-unrecognized or empty snapshot) must not ingest — it would bump
/// freshness without any data behind it (#268/C2).
#[must_use]
pub(crate) fn has_recognized_window(quota: &ProviderQuota) -> bool {
    quota.session.is_some() || quota.weekly.is_some() || !quota.model_windows.is_empty()
}

/// Whether the raw snapshot carried any window slot at all. Used to distinguish a
/// genuine format drift (windows present but none recognized -> warn) from a benign
/// empty snapshot.
#[must_use]
pub(crate) fn snapshot_has_window(snapshot: &RateLimitSnapshot) -> bool {
    snapshot.primary.is_some() || snapshot.secondary.is_some()
}

#[cfg(test)]
#[path = "quota_rate_limit_tests.rs"]
mod tests;

/// `account/rateLimits/updated` → the plan's quota windows.
pub(crate) fn handle_account_rate_limits_updated(
    params: AccountRateLimitsUpdatedParams,
    sink: &Arc<dyn SessionSink>,
) {
    // Another metered bucket's windows would overwrite the plan's, then linger
    // once that bucket stops reporting.
    if !is_plan_bucket(&params.rate_limits) {
        return;
    }
    let quota = normalize_rate_limit_snapshot(&params.rate_limits, mainframe_types::time::now_ms());
    // C2 (#268): a snapshot that recognizes zero windows must not ingest — it would
    // bump freshness with no data behind it. Warn only when slots were present but
    // unrecognized (a genuine format drift), staying quiet on a benign empty snapshot.
    if !has_recognized_window(&quota) {
        if snapshot_has_window(&params.rate_limits) {
            tracing::warn!("snapshot had windows but none were recognized; skipping ingest");
        }
        return;
    }
    sink.on_provider_quota("codex", quota);
}
