//! Classifies a failed GitHub response into `GitHubError`: moves, missing
//! issues, rate limits (with how long to wait) and auth failures.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::header::{HeaderMap, RETRY_AFTER};
use reqwest::{Response, StatusCode};

use super::GitHubError;
use crate::rest::snippet;

/// GitHub's advice for a secondary rate limit that names no wait: "wait for
/// at least one minute before retrying".
const SECONDARY_LIMIT_WAIT: Duration = Duration::from_secs(60);

/// For calls on one issue: GitHub answers 410 for an issue deleted from a
/// repo the token can read, and 404 when it cannot. A 410 on the repo's
/// collection means Issues is disabled, so it keeps GitHub's message.
pub(super) fn deleted_is_not_found(err: GitHubError) -> GitHubError {
    match err {
        GitHubError::Request { status: 410, .. } => GitHubError::NotFound,
        other => other,
    }
}

pub(super) async fn check_status(response: Response) -> Result<Response, GitHubError> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    if status.is_redirection() {
        return Err(GitHubError::Moved);
    }
    if status == StatusCode::NOT_FOUND {
        return Err(GitHubError::NotFound);
    }
    let headers = response.headers().clone();
    let body = response.text().await.unwrap_or_default();
    if is_rate_limited(status, &headers, &body) {
        return Err(GitHubError::RateLimited {
            wait: rate_limit_wait(&headers),
        });
    }
    let message = snippet(&body);
    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return Err(GitHubError::Auth(message));
    }
    Err(GitHubError::Request {
        status: status.as_u16(),
        message,
    })
}

/// GitHub answers both limits with 403 or 429. A 403 is a rate limit only
/// with `Retry-After`, an exhausted primary budget, or a secondary-limit
/// message (the check octokit's throttling plugin uses); any other 403 is
/// an auth failure.
fn is_rate_limited(status: StatusCode, headers: &HeaderMap, body: &str) -> bool {
    if status == StatusCode::TOO_MANY_REQUESTS {
        return true;
    }
    status == StatusCode::FORBIDDEN
        && (headers.contains_key(RETRY_AFTER)
            || rate_limit_remaining_is_zero(headers)
            || body.to_ascii_lowercase().contains("secondary rate limit"))
}

/// GitHub's order: `Retry-After` if present, else the primary reset time if
/// the budget is spent, else at least a minute.
fn rate_limit_wait(headers: &HeaderMap) -> Duration {
    retry_after(headers)
        .or_else(|| {
            rate_limit_remaining_is_zero(headers)
                .then(|| rate_limit_reset_wait(headers))
                .flatten()
        })
        .unwrap_or(SECONDARY_LIMIT_WAIT)
}

fn header_u64(headers: &HeaderMap, name: impl reqwest::header::AsHeaderName) -> Option<u64> {
    headers.get(name)?.to_str().ok()?.parse().ok()
}

fn retry_after(headers: &HeaderMap) -> Option<Duration> {
    header_u64(headers, RETRY_AFTER).map(Duration::from_secs)
}

fn rate_limit_remaining_is_zero(headers: &HeaderMap) -> bool {
    header_u64(headers, "x-ratelimit-remaining") == Some(0)
}

fn rate_limit_reset_wait(headers: &HeaderMap) -> Option<Duration> {
    let reset = header_u64(headers, "x-ratelimit-reset")?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
    Some(Duration::from_secs(reset.saturating_sub(now)))
}
