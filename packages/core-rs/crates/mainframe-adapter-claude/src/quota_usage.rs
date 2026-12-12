use chrono::DateTime;
use mainframe_types::adapter::{ProviderQuota, ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};
use serde::Deserialize;

#[derive(Deserialize)]
struct Usage {
    rate_limits_available: Option<bool>,
    rate_limits: RateLimits,
}

#[derive(Deserialize)]
struct RateLimits {
    five_hour: Option<Limit>,
    seven_day: Option<Limit>,
    seven_day_opus: Option<Limit>,
    seven_day_sonnet: Option<Limit>,
    model_scoped: Option<Vec<ModelLimit>>,
}

#[derive(Deserialize)]
struct ModelLimit {
    display_name: String,
    #[serde(flatten)]
    limit: Limit,
}

#[derive(Deserialize)]
struct Limit {
    utilization: f64,
    resets_at: Option<String>,
}

impl Limit {
    fn window(self, kind: QuotaWindowKind, now: i64, label: Option<String>) -> QuotaWindow {
        QuotaWindow {
            kind,
            used_percent: self.utilization,
            resets_at: self
                .resets_at
                .and_then(|time| DateTime::parse_from_rfc3339(&time).ok())
                .map(|date| date.timestamp_millis()),
            observed_at: Some(now),
            label,
        }
    }
}

pub(crate) async fn get_usage(binary: &str, path: &str, now: i64) -> Option<ProviderQuota> {
    let mut reply = crate::control_probe::probe(
        binary,
        path,
        None,
        &[("init", "initialize"), ("quota", "get_usage")],
    )
    .await?;
    let usage: Usage = serde_json::from_value(reply.get_mut("response")?.take()).ok()?;
    if usage.rate_limits_available == Some(false) {
        return None;
    }
    usage.rate_limits.quota(now)
}

impl RateLimits {
    fn quota(self, now: i64) -> Option<ProviderQuota> {
        let session = self
            .five_hour
            .map(|limit| limit.window(QuotaWindowKind::Session, now, None));
        let weekly = self
            .seven_day
            .map(|limit| limit.window(QuotaWindowKind::Weekly, now, None));
        let mut model_windows = Vec::new();
        for model in self.model_scoped.unwrap_or_default() {
            add_model(&mut model_windows, model.display_name, model.limit, now);
        }
        for (label, limit) in [
            ("opus", self.seven_day_opus),
            ("sonnet", self.seven_day_sonnet),
        ] {
            if let Some(limit) = limit {
                add_model(&mut model_windows, label.to_owned(), limit, now);
            }
        }
        if session.is_none() && weekly.is_none() && model_windows.is_empty() {
            return None;
        }
        Some(ProviderQuota {
            status: ProviderQuotaStatus::Ok,
            session,
            weekly,
            model_windows,
            observed_at: now,
            account_identity: None,
        })
    }
}

fn add_model(windows: &mut Vec<QuotaWindow>, mut label: String, limit: Limit, now: i64) {
    if label.trim().is_empty()
        || windows.iter().any(|w| {
            w.label
                .as_ref()
                .is_some_and(|s| s.eq_ignore_ascii_case(&label))
        })
    {
        return;
    }
    if label.eq_ignore_ascii_case("opus") || label.eq_ignore_ascii_case("sonnet") {
        label.make_ascii_lowercase();
    }
    windows.push(limit.window(QuotaWindowKind::WeeklyModel, now, Some(label)));
}
