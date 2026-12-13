//! How a GitHub rate-limit answer is told apart from an auth failure, and
//! how long `RateLimited` says to wait.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use wiremock::ResponseTemplate;

use super::GitHubError;
use super::errors_tests::get_issue_error;

#[tokio::test]
async fn forbidden_with_retry_after_maps_to_rate_limited() {
    let err = get_issue_error(
        ResponseTemplate::new(403)
            .insert_header("Retry-After", "120")
            .set_body_string("secondary rate limit"),
        "tok",
    )
    .await;
    assert_eq!(
        err,
        GitHubError::RateLimited {
            wait: Duration::from_secs(120)
        }
    );
}

#[tokio::test]
async fn forbidden_primary_rate_limit_with_no_retry_after_maps_to_rate_limited() {
    // GitHub's primary rate limit answers 403 with `x-ratelimit-remaining: 0`
    // and no `Retry-After` — only the secondary limit sends `Retry-After`.
    let reset_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
        + 300;
    let err = get_issue_error(
        ResponseTemplate::new(403)
            .insert_header("x-ratelimit-remaining", "0")
            .insert_header("x-ratelimit-reset", reset_at.to_string().as_str())
            .set_body_string("API rate limit exceeded"),
        "tok",
    )
    .await;
    match err {
        GitHubError::RateLimited { wait } => {
            assert!(wait.as_secs() <= 300 && wait.as_secs() >= 295, "{wait:?}");
        }
        other => panic!("expected RateLimited, got {other:?}"),
    }
}

#[tokio::test]
async fn forbidden_with_nonzero_remaining_still_maps_to_auth() {
    let err = get_issue_error(
        ResponseTemplate::new(403)
            .insert_header("x-ratelimit-remaining", "42")
            .set_body_string("Bad credentials"),
        "tok",
    )
    .await;
    assert!(matches!(err, GitHubError::Auth(_)));
}

#[tokio::test]
async fn too_many_requests_with_a_spent_budget_waits_for_the_reset() {
    let reset_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
        + 300;
    let err = get_issue_error(
        ResponseTemplate::new(429)
            .insert_header("X-RateLimit-Remaining", "0")
            .insert_header("X-RateLimit-Reset", reset_at.to_string().as_str())
            .set_body_string("rate limited"),
        "tok",
    )
    .await;
    match err {
        GitHubError::RateLimited { wait } => {
            assert!(wait.as_secs() <= 300 && wait.as_secs() >= 295, "{wait:?}");
        }
        other => panic!("expected RateLimited, got {other:?}"),
    }
}

#[tokio::test]
async fn forbidden_secondary_rate_limit_without_retry_after_waits_a_minute() {
    // A secondary limit can answer 403 with budget left and no `Retry-After`.
    // Without the message check it reads as bad credentials and the sync
    // asks the user to reconnect.
    let err = get_issue_error(
        ResponseTemplate::new(403)
            .insert_header("x-ratelimit-remaining", "4000")
            .set_body_json(serde_json::json!({
                "message": "You have exceeded a secondary rate limit. Please wait a few minutes before you try again."
            })),
        "tok",
    )
    .await;
    assert_eq!(
        err,
        GitHubError::RateLimited {
            wait: Duration::from_secs(60)
        }
    );
}

#[tokio::test]
async fn too_many_requests_honours_retry_after() {
    let err = get_issue_error(
        ResponseTemplate::new(429)
            .insert_header("Retry-After", "30")
            .insert_header("x-ratelimit-remaining", "4000"),
        "tok",
    )
    .await;
    assert_eq!(
        err,
        GitHubError::RateLimited {
            wait: Duration::from_secs(30)
        }
    );
}
