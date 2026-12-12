use super::*;
use mainframe_types::adapter::{ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};
use serde_json::{Value, json};

const GET_USAGE: &str = include_str!("__fixtures__/get_usage.json");

const NOW: i64 = 1_752_814_800_000;
const USAGE: &str = "Current session: 19% used \u{b7} resets Jul 18 at 10:10am (Europe/Bucharest)";

fn read_identity_fixed(identity: &'static str) -> Box<ReadIdentity> {
    Box::new(move || Box::pin(async move { identity.to_string() }))
}

#[test]
fn usage_output_returns_stdout_on_a_successful_exit() {
    let result = usage_output_to_result(true, Some(0), USAGE.as_bytes(), b"");
    assert_eq!(result.unwrap(), USAGE);
}

#[test]
fn usage_output_errors_with_code_and_stderr_snippet_on_a_nonzero_exit() {
    let result = usage_output_to_result(false, Some(1), b"", b"boom: not logged in");
    let err = result.unwrap_err().to_string();
    assert!(err.contains("code 1"), "err was: {err}");
    assert!(err.contains("boom: not logged in"), "err was: {err}");
}

#[test]
fn usage_output_errors_even_when_stdout_is_nonempty_on_a_nonzero_exit() {
    // A nonzero exit must never surface stdout as success — that would ingest
    // and wipe the last-known quota.
    let result = usage_output_to_result(false, None, USAGE.as_bytes(), b"killed");
    assert!(result.is_err());
}

const FAKE_CLAUDE: &str = r#"
import json, sys
from pathlib import Path
trace = Path(__file__).with_name("trace")
def record(step):
    with trace.open("a") as out:
        print(step, file=out)

if "/usage" in sys.argv:
    record("/usage")
    print(Path(__file__).with_name("usage").read_text())
    sys.exit(0)

assert "--no-session-persistence" in sys.argv
for flag in ("--input-format", "--output-format"):
    assert sys.argv[sys.argv.index(flag) + 1] == "stream-json"
for expected in ("initialize", "get_usage"):
    request = json.loads(sys.stdin.readline())
    assert request["type"] == "control_request"
    assert request["request"]["subtype"] == expected
    record(expected)
    if expected == "initialize":
        event = {"type":"control_response","response":{"subtype":"success","response":{}}}
    else:
        event = json.loads(Path(__file__).with_name("reply").read_text())
        print(json.dumps({"type":"control_response","response":{"request_id":"other","subtype":"error"}}))
    event["response"]["request_id"] = request["request_id"]
    print(json.dumps(event), flush=True)
"#;

async fn fake_pull(response: Value, usage: &str) -> (ProviderQuota, String) {
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join("claude");
    std::fs::write(dir.path().join("reply"), response.to_string()).unwrap();
    mainframe_runtime::test_support::write_python_script(&exe, FAKE_CLAUDE).unwrap();
    std::fs::write(dir.path().join("usage"), usage).unwrap();
    let quota = pull_claude_quota(PullClaudeQuotaDeps {
        binary: &exe.to_string_lossy(),
        path: "/usr/bin:/bin",
        read_identity: Some(&read_identity_fixed("fixture")),
        now: NOW,
    })
    .await
    .unwrap();
    (
        quota,
        std::fs::read_to_string(dir.path().join("trace")).unwrap(),
    )
}

#[tokio::test]
async fn polls_structured_quota_without_a_prompt_or_text_fallback() {
    let (quota, trace) = fake_pull(serde_json::from_str(GET_USAGE).unwrap(), USAGE).await;
    assert_eq!(trace, "initialize\nget_usage\n");
    assert_eq!(quota.status, ProviderQuotaStatus::Ok);
    assert_eq!(quota.account_identity.as_deref(), Some("fixture"));
    assert_eq!(quota.observed_at, NOW);
    assert_eq!(quota.session, None);
    let weekly = QuotaWindow {
        kind: QuotaWindowKind::Weekly,
        used_percent: 17.0,
        resets_at: Some(1_893_542_400_000),
        observed_at: Some(NOW),
        label: None,
    };
    assert_eq!(quota.weekly, Some(weekly.clone()));
    assert_eq!(
        quota.model_windows,
        vec![QuotaWindow {
            kind: QuotaWindowKind::WeeklyModel,
            label: Some("Example model".into()),
            ..weekly
        }]
    );
}

#[tokio::test]
async fn maps_a_populated_session_and_legacy_model_limits() {
    let (quota, _) = fake_pull(
        json!({
            "type":"control_response", "response":{"subtype":"success","response":{"rate_limits":{
                "five_hour":{"utilization":0,"resets_at":"2030-01-02T02:00:00+02:00"},
                "seven_day_opus":{"utilization":31,"resets_at":null},
                "seven_day_sonnet":{"utilization":72,"resets_at":"unknown"},
                "other_window":{"utilization":88}
            }}}
        }),
        USAGE,
    )
    .await;
    assert_eq!(
        quota.session,
        Some(QuotaWindow {
            kind: QuotaWindowKind::Session,
            used_percent: 0.0,
            resets_at: Some(1_893_542_400_000),
            observed_at: Some(NOW),
            label: None,
        })
    );
    assert_eq!(quota.model_windows.len(), 2);
    for (window, (label, percent)) in quota
        .model_windows
        .iter()
        .zip([("opus", 31.0), ("sonnet", 72.0)])
    {
        assert_eq!(window.kind, QuotaWindowKind::WeeklyModel);
        assert_eq!(window.label.as_deref(), Some(label));
        assert_eq!(window.used_percent, percent);
        assert_eq!(window.resets_at, None);
    }
}

#[tokio::test]
async fn scoped_models_take_precedence_and_match_live_warning_labels() {
    let (quota, _) = fake_pull(
        json!({
            "type":"control_response","response":{"subtype":"success","response":{"rate_limits":{
                "model_scoped":[
                    {"display_name":"Opus","utilization":24},
                    {"display_name":"Sonnet","utilization":43}
                ],
                "seven_day_opus":{"utilization":12},
                "seven_day_sonnet":{"utilization":18}
            }}}
        }),
        USAGE,
    )
    .await;
    assert_eq!(quota.model_windows.len(), 2);
    for (model, (limit_type, percent)) in quota
        .model_windows
        .iter()
        .zip([("seven_day_opus", 24.0), ("seven_day_sonnet", 43.0)])
    {
        let info = json!({"rateLimitType":limit_type,"utilization":0.8});
        let warning =
            crate::quota_rate_limit::normalize_rate_limit_event(Some(&info), NOW).unwrap();
        assert_eq!(model.label, warning.model_windows[0].label);
        assert_eq!(model.used_percent, percent);
    }
}

#[tokio::test]
async fn unsupported_get_usage_falls_back_to_the_text_parser() {
    let (quota, trace) = fake_pull(
        json!({
            "type":"control_response","response":{"subtype":"error","error":"unsupported subtype"}
        }),
        USAGE,
    )
    .await;
    assert_eq!(trace, "initialize\nget_usage\n/usage\n");
    assert_eq!(quota.status, ProviderQuotaStatus::Ok);
    assert_eq!(quota.observed_at, NOW);
    assert_eq!(quota.session.unwrap().used_percent, 19.0);
    assert_eq!(quota.account_identity.as_deref(), Some("fixture"));
}

#[tokio::test]
async fn stamps_the_identity_even_when_the_provider_parses_to_unknown() {
    let (quota, trace) = fake_pull(
        json!({
            "type":"control_response","response":{"subtype":"success","response":{
                "rate_limits":{"five_hour":null,"unrecognized":{"utilization":1}}
            }}
        }),
        "garbage line",
    )
    .await;
    assert_eq!(trace, "initialize\nget_usage\n/usage\n");
    assert_eq!(quota.status, ProviderQuotaStatus::Unknown);
    assert_eq!(quota.account_identity.as_deref(), Some("fixture"));
}
