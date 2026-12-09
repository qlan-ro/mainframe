use super::*;

const NOW: i64 = 1_720_000_000_000;

fn win(kind: QuotaWindowKind, used_percent: f64, resets_at: Option<i64>) -> QuotaWindow {
    QuotaWindow {
        kind,
        used_percent,
        resets_at,
        observed_at: None,
        label: None,
    }
}

#[test]
fn effective_reset_uses_resets_at_when_present() {
    let window = win(QuotaWindowKind::Session, 10.0, Some(5_000));
    assert_eq!(effective_reset_at(&window, 1_000), 5_000);
}

#[test]
fn effective_reset_synthesizes_session_ceiling_when_null() {
    let window = win(QuotaWindowKind::Session, 10.0, None);
    assert_eq!(
        effective_reset_at(&window, 1_000),
        1_000 + SESSION_WINDOW_DURATION_MS
    );
}

#[test]
fn effective_reset_anchors_the_ceiling_on_the_windows_own_observed_at() {
    let window = QuotaWindow {
        kind: QuotaWindowKind::Session,
        used_percent: 10.0,
        resets_at: None,
        observed_at: Some(2_000),
        label: None,
    };
    // Blob observed_at (9_000) is ignored in favour of the window's own 2_000.
    assert_eq!(
        effective_reset_at(&window, 9_000),
        2_000 + SESSION_WINDOW_DURATION_MS
    );
}

#[test]
fn effective_reset_synthesizes_weekly_ceiling_when_null() {
    let window = win(QuotaWindowKind::Weekly, 10.0, None);
    assert_eq!(
        effective_reset_at(&window, 1_000),
        1_000 + WEEKLY_WINDOW_DURATION_MS
    );
}

#[test]
fn window_is_trusted_before_effective_reset() {
    let window = win(QuotaWindowKind::Session, 10.0, Some(NOW + 1));
    assert!(is_window_trusted(&window, NOW, NOW));
}

#[test]
fn window_is_untrusted_at_effective_reset() {
    let window = win(QuotaWindowKind::Session, 10.0, Some(NOW));
    assert!(!is_window_trusted(&window, NOW, NOW));
}
