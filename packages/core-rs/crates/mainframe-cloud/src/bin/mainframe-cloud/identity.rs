use axum::{
    extract::{Request, State},
    http::{StatusCode, header},
    middleware::Next,
    response::Response,
};
use mainframe_cloud::{
    ApiError, ApiResult, Body, Caller, CloudStore, Data, SessionGrant, VerifiedMember,
};
use serde::Deserialize;

pub(crate) struct Device {
    pub code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub interval: u64,
    pub expires_in: u64,
}

pub(crate) trait Provider: Clone + Send + Sync + 'static {
    fn start(&self) -> impl Future<Output = Result<Device, ApiError>> + Send;
    fn exchange(&self, code: &str) -> impl Future<Output = Result<String, ApiError>> + Send;
    fn profile(&self, token: &str)
    -> impl Future<Output = Result<VerifiedMember, ApiError>> + Send;
}

pub(crate) fn unavailable() -> ApiError {
    ApiError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "identity_unavailable",
        "Can’t reach the identity provider. Try again.",
    )
}

pub(crate) async fn authenticate(
    State(store): State<CloudStore>,
    mut req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let auth = req
        .headers_mut()
        .remove(header::AUTHORIZATION)
        .ok_or_else(ApiError::unauthenticated)?;
    let token = auth
        .to_str()
        .ok()
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(ApiError::unauthenticated)?;
    req.extensions_mut()
        .insert(store.authenticate(token).await?);
    Ok(next.run(req).await)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Refresh {
    refresh_token: String,
}

pub(crate) async fn refresh(
    State(store): State<CloudStore>,
    Body(input): Body<Refresh>,
) -> ApiResult<SessionGrant> {
    store.refresh(&input.refresh_token).await.map(Data)
}

pub(crate) async fn sign_out(
    State(store): State<CloudStore>,
    Caller(member): Caller,
) -> ApiResult<()> {
    store.sign_out(member, false).await.map(Data)
}

pub(crate) async fn everywhere(
    State(store): State<CloudStore>,
    Caller(member): Caller,
) -> ApiResult<()> {
    store.sign_out(member, true).await.map(Data)
}
