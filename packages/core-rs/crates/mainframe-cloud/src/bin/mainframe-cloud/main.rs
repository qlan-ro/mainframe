#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]
mod identity;
mod sign_in;
#[cfg(test)]
mod tests;

use axum::{
    Router,
    http::{HeaderValue, Method, header},
    middleware,
    routing::post,
};
use identity::Provider;
use mainframe_cloud::CloudStore;
use std::env;
use std::path::Path;
use tower_http::cors::CorsLayer;

fn app(store: CloudStore, provider: Provider, origins: Vec<HeaderValue>) -> Router {
    let protected =
        mainframe_cloud::routes()
            .with_state(store.clone())
            .layer(middleware::from_fn_with_state(
                provider.clone(),
                identity::authenticate,
            ));
    let login = Router::new()
        .route("/v1/auth/device", post(sign_in::start))
        .route("/v1/auth/token", post(sign_in::poll))
        .with_state(provider);
    protected
        .merge(login)
        .layer(
            CorsLayer::new()
                .allow_origin(origins)
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::PATCH,
                    Method::DELETE,
                ])
                .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]),
        )
        .merge(mainframe_cloud::worker_callback(store))
        .layer(middleware::map_response(
            |mut response: axum::response::Response| async move {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            },
        ))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let provider = Provider::configured()?;
    let origins = env::var("MAINFRAME_CLOUD_ORIGINS")?
        .split(',')
        .map(|s| s.trim().parse())
        .collect::<Result<Vec<HeaderValue>, _>>()?;
    if origins
        .iter()
        .any(|o| o == "*" || o == "null" || o.is_empty())
    {
        return Err("Specify the allowed desktop origins.".into());
    }
    let port = env::var("MAINFRAME_CLOUD_PORT")?.parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let store = CloudStore::open(Path::new(&env::var("MAINFRAME_CLOUD_DATABASE")?))?;
    axum::serve(listener, app(store, provider, origins)).await?;
    Ok(())
}
