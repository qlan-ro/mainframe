use super::*;
use crate::identity::{Device, Provider};
use axum::{body::Body, http::Request, response::Response};
use mainframe_cloud::{ApiError, VerifiedMember};
use tower::ServiceExt;

pub(super) type Hold = Option<(Arc<Notify>, Arc<Notify>)>;

impl Fake {
    pub(super) fn hold(&self, mode: &str) -> Hold {
        (self.mode == mode).then(|| (self.reached.clone(), self.release.clone()))
    }
}

pub(super) async fn held(hold: Hold) {
    if let Some((reached, release)) = hold {
        reached.notify_one();
        release.notified().await;
    }
}

/// The real provider, plus a signal once an exchange has returned.
#[derive(Clone)]
pub(super) struct Observed {
    pub(super) github: github::Github,
    pub(super) exchanged: Arc<Notify>,
}

impl Provider for Observed {
    async fn start(&self) -> Result<Device, ApiError> {
        self.github.start().await
    }

    async fn exchange(&self, code: &str) -> Result<String, ApiError> {
        let result = self.github.exchange(code).await;
        self.exchanged.notify_one();
        result
    }

    async fn profile(&self, token: &str) -> Result<VerifiedMember, ApiError> {
        self.github.profile(token).await
    }
}

impl Service {
    fn mode(&self, mode: &'static str) {
        self.fake.lock().unwrap().mode = mode;
    }

    async fn poll_until_held(&self, code: &Value) -> JoinHandle<Response> {
        let request = Request::post("/v1/auth/token")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"deviceCode":code}).to_string()))
            .unwrap();
        let app = self.app.clone();
        let poll = tokio::spawn(async move { app.oneshot(request).await.unwrap() });
        let reached = self.fake.lock().unwrap().reached.clone();
        reached.notified().await;
        poll
    }

    fn release(&self) {
        self.fake.lock().unwrap().release.notify_one();
    }
}

#[tokio::test]
async fn a_dropped_poll_keeps_the_sign_in_for_a_later_one() {
    for stage in ["hold_exchange", "hold_profile"] {
        let s = Service::new().await;
        let code = s.start().await;
        wait_interval().await;
        s.mode(stage);
        let poll = s.poll_until_held(&code).await;
        poll.abort();
        assert!(poll.await.unwrap_err().is_cancelled());
        s.mode("ok");
        s.release();
        tokio::time::timeout(Duration::from_secs(5), s.exchanged.notified())
            .await
            .unwrap();
        error(s.poll(&code), 400, "authorization_pending").await;
        advance(25).await;
        assert!(data(s.poll(&code)).await["accessToken"].is_string());
        assert_eq!(s.fake.lock().unwrap().polls, 1, "{stage}");
    }
}

#[tokio::test]
async fn a_concurrent_poll_waits_and_success_ends_the_challenge() {
    for stage in ["hold_exchange", "hold_profile"] {
        let s = Service::new().await;
        let code = s.start().await;
        wait_interval().await;
        s.mode(stage);
        let first = s.poll_until_held(&code).await;
        error(s.poll(&code), 400, "authorization_pending").await;
        s.mode("ok");
        s.release();
        assert_eq!(first.await.unwrap().status(), 200, "{stage}");
        error(s.poll(&code), 400, "expired_token").await;
        assert_eq!(s.fake.lock().unwrap().polls, 1, "{stage}");
    }
}

#[tokio::test]
async fn a_failed_profile_read_retries_without_a_second_exchange() {
    let s = Service::new().await;
    for (exchanges, mode) in [(1, "malformed"), (2, "slow")] {
        s.mode(mode);
        let code = s.start().await;
        wait_interval().await;
        error(s.poll(&code), 503, "identity_unavailable").await;
        s.mode("ok");
        error(s.poll(&code), 400, "authorization_pending").await;
        wait_interval().await;
        assert!(data(s.poll(&code)).await["accessToken"].is_string());
        assert_eq!(s.fake.lock().unwrap().polls, exchanges, "{mode}");
    }
}
