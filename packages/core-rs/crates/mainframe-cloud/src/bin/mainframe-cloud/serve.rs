use crate::client_address::Proxies;
use crate::{
    Failure, commands,
    config::Config,
    github::Github,
    identity::{self, Provider},
    limit::{Limit, POLLS, STARTS, per_client},
    request_log, sign_in,
};
use axum::{
    Router,
    extract::State,
    http::{HeaderValue, Method, header},
    middleware,
    routing::{get, post},
};
use mainframe_cloud::{ApiResult, CloudStore, Data};
use std::{net::SocketAddr, time::Duration};
use tokio::{
    net::TcpListener,
    signal::unix::{SignalKind, signal},
    sync::watch,
    time::timeout,
};
use tower_http::cors::CorsLayer;

/// Requests and relay streams share this time to finish. The Compose file allows a little more.
const GRACE: Duration = Duration::from_secs(20);

async fn healthz(State(store): State<CloudStore>) -> ApiResult<&'static str> {
    store.healthy().await.map(|()| Data("ok"))
}

fn cors(origins: Vec<HeaderValue>) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
}

pub(crate) fn app(
    store: CloudStore,
    provider: impl Provider,
    origins: Vec<HeaderValue>,
    proxies: Proxies,
) -> Router {
    let (api, callbacks) = mainframe_cloud::service_routes(store.clone());
    let logout = Router::new()
        .route("/v1/auth/sign-out", post(identity::sign_out))
        .route("/v1/auth/sign-out-everywhere", post(identity::everywhere))
        .with_state(store.clone());
    let protected = api.merge(logout).layer(middleware::from_fn_with_state(
        store.clone(),
        identity::authenticate,
    ));
    let limit =
        |most| middleware::from_fn_with_state(Limit::new(proxies.clone(), most), per_client);
    let (starts, polls) = sign_in::routes(store.clone(), provider);
    let login = Router::new()
        .route("/v1/auth/refresh", post(identity::refresh))
        .with_state(store.clone())
        .merge(polls)
        .layer(limit(POLLS))
        .merge(starts.layer(limit(STARTS)));
    let health = Router::new()
        .route(request_log::HEALTH, get(healthz))
        .with_state(store);
    protected
        .merge(login)
        .layer(cors(origins))
        .merge(callbacks)
        .merge(health)
        .layer(middleware::map_response(
            |mut response: axum::response::Response| async move {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            },
        ))
        .layer(middleware::from_fn(request_log::record))
}

async fn stopped(mut stop: watch::Receiver<bool>) {
    // An error means that the sender is gone, which also ends the service.
    drop(stop.wait_for(|stop| *stop).await);
}

async fn listen(
    listener: TcpListener,
    router: Router,
    stop: watch::Receiver<bool>,
) -> std::io::Result<()> {
    let service = router.into_make_service_with_connect_info::<SocketAddr>();
    axum::serve(listener, service)
        .with_graceful_shutdown(stopped(stop))
        .await
}

pub(crate) async fn run(config: Config) -> Result<(), Failure> {
    let _instance = commands::lock(&config.database)?;
    let provider = Github::configured(config.client_id)?;
    let store = CloudStore::open(&config.database)?.with_storage(config.storage);
    let (stop, stopping) = watch::channel(false);
    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;

    let public = TcpListener::bind(config.listen).await?;
    let queue = match config.queue {
        Some(address) => Some(TcpListener::bind(address).await?),
        None => None,
    };
    let router = app(store.clone(), provider, config.origins, config.proxies);
    let private = mainframe_cloud::queue_router(store.clone());
    let private_stop = stopping.clone();
    let servers = async {
        tokio::try_join!(listen(public, router, stopping), async {
            match queue {
                Some(queue) => listen(queue, private, private_stop).await,
                None => Ok(()),
            }
        })
    };
    tracing::info!(address = %config.listen, public_url = %config.public_url, "mainframe-cloud ready");
    tokio::pin!(servers);
    tokio::select! {
        ended = &mut servers => { ended?; }
        _ = terminate.recv() => {}
        _ = interrupt.recv() => {}
    }
    tracing::info!("stopping");
    stop.send_replace(true);
    let finished = timeout(GRACE, async {
        tokio::join!(servers, store.close_streams()).0
    })
    .await;
    store.flush().await.map_err(|error| error.message)?;
    match finished {
        Ok(ended) => ended.map(drop)?,
        Err(_) => tracing::warn!("some connections did not finish in time"),
    }
    tracing::info!("stopped");
    Ok(())
}
