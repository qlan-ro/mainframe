use super::*;

#[tokio::test]
async fn google_pulls_both_quota_groups_with_each_reset_window() {
    let fixture = Fixture::new();
    let source = fixture.adapter.quota_source().unwrap();
    let path = fixture.adapter.path.as_str().to_string();
    let quota = source.pull("agy".into(), path).await.unwrap();
    let session = quota.session.unwrap();
    assert_eq!(session.used_percent, 25.0);
    assert_eq!(session.resets_at, Some(1_893_456_000_000));
    assert_eq!(quota.weekly.unwrap().used_percent, 50.0);
    let secondary: Vec<_> = quota
        .model_windows
        .iter()
        .map(|w| (w.kind, w.used_percent, w.label.as_deref(), w.resets_at))
        .collect();
    use mainframe_types::adapter::QuotaWindowKind::{Session, WeeklyModel};
    assert_eq!(
        secondary,
        [
            (Session, 100.0, Some("Claude & GPT"), None),
            (WeeklyModel, 0.0, Some("Claude & GPT"), None)
        ]
    );
}
