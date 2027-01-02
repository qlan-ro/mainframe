//! The axum app assembly.
//!
//! CORS (localhost-origin echo, `OPTIONS → 204`, `X-Content-Type-Options:
//! nosniff`), the 30mb JSON body limit, the auth middleware over the HTTP routes,
//! negotiated gzip/brotli response compression, `GET /health`, the mounted
//! route modules, and the WS upgrade routes.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Request, State};
use axum::http::header::{
    ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS, ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN,
};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::{Next, from_fn, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get};
use tower_http::limit::RequestBodyLimitLayer;

use crate::acp_ws::acp_ws_handler;
use crate::ctx::AppCtx;
use crate::lsp_websocket::lsp_ws_handler;
use crate::middleware::auth::auth_middleware;
use crate::middleware::compression::compression_layer;
use crate::middleware::finish::finish_changes;
use crate::middleware::json_body::require_json_body;
use crate::middleware::source::check_source;
use crate::routes;
use crate::websocket::ws_handler;

/// 30mb JSON body limit. Public so integration tests can assert both edges of
/// the limit against this value instead of hardcoding it.
pub const BODY_LIMIT_BYTES: usize = 30 * 1024 * 1024;

/// Builds the axum app: the HTTP routes (health + the route modules) sit behind
/// the source check, the auth middleware and the JSON body check. The WS upgrades
/// share the source check and authenticate themselves, as do the preview pages and
/// the shared bot routes. CORS and the body limit wrap everything.
pub fn build_app(ctx: Arc<AppCtx>) -> Router {
    build_app_with(ctx, crate::shared_bot::SharedBotConfig::from_env())
}

/// [`build_app`] with `/shared-bot` mounted, and little else, when `shared_bot` configures it.
pub fn build_app_with(
    ctx: Arc<AppCtx>,
    shared_bot: Option<crate::shared_bot::SharedBotConfig>,
) -> Router {
    let confined = shared_bot.is_some();
    let mut http = http_routes(&ctx)
        .merge(routes::artifact_preview::router())
        .merge(routes::bundle_previews::router())
        .merge(routes::branch_sources::router(&ctx))
        .merge(routes::provider_setup::router(&ctx))
        .merge(routes::voice::router(&ctx));

    // Plugin routes — the PluginManager owns a parent router (listing + per-plugin
    // sub-routers) mounted under `/api/plugins`, behind the auth layer. Its state
    // is already applied (Router<()>), so it nests as a service.
    {
        let plugin_manager = &ctx.infra.plugin_manager;
        http = http.nest_service("/api/plugins", plugin_manager.router());
    }

    let http = http
        // Explicit 404 fallback so the auth layer also covers unmatched paths: a
        // non-loopback caller without a token gets 401 (not 404) on any path.
        .fallback(not_found)
        .layer(from_fn(require_json_body))
        .layer(from_fn_with_state(Arc::clone(&ctx), auth_middleware))
        // Outermost layer of the HTTP router only: the WS upgrades merged below
        // must never pass through the compressor.
        .layer(compression_layer());

    let app = Router::new()
        .merge(http)
        .merge(socket_routes())
        // A frame loads these pages and can't send a token, so each takes a ticket for one load.
        .merge(routes::html_previews::document_router())
        .merge(routes::bundle_previews::document_router())
        // Authorized per call by Cloud, never by the daemon token or loopback.
        .merge(
            crate::shared_bot::router(&ctx, shared_bot)
                .layer(from_fn(require_json_body))
                .layer(compression_layer()),
        )
        .layer(from_fn_with_state(Arc::clone(&ctx), check_source))
        // Orchestration MCP endpoint — authenticates itself with per-spawn
        // bearer tokens; outside the auth layer (its loopback bypass would
        // admit any local process) and outside the compressor.
        .merge(routes::mcp::router())
        .merge(crate::external_mcp::router())
        // axum's built-in 2 MB extractor limit shadows the layer below unless
        // disabled — without this, any body over ~2 MB (a ~1.5 MB attachment,
        // base64-inflated) gets an empty-bodied 413 before the handler runs.
        .layer(DefaultBodyLimit::disable())
        .layer(RequestBodyLimitLayer::new(BODY_LIMIT_BYTES))
        .merge(move_uploads(&ctx))
        // CORS is the outermost layer so `OPTIONS` is answered (204) before auth.
        .layer(from_fn_with_state(Arc::clone(&ctx), cors_middleware));
    let app = if confined {
        app.layer(from_fn(crate::shared_bot::confine))
    } else {
        app
    };
    crate::middleware::gateway::guard(app, &ctx).with_state(ctx)
}

/// A moved session's files as raw bytes, which may be larger than the JSON body limit.
fn move_uploads(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    let auth = from_fn_with_state(Arc::clone(ctx), auth_middleware);
    let source = from_fn_with_state(Arc::clone(ctx), check_source);
    routes::session_moves::upload_router()
        .layer(auth)
        .layer(source)
}

/// The WS upgrades. Each reads its token from the query, never from the
/// `Authorization` header that the auth layer checks.
fn socket_routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/", any(ws_handler))
        // Proxies to the spawned language server.
        .route("/lsp/{project_id}/{language}", any(lsp_ws_handler))
        // ACP v2 chat facade; `{profile}` must name a registered adapter.
        .route("/acp/{profile}", any(acp_ws_handler))
}

/// Terminal 404 for any unmatched path. It runs after auth, so a non-loopback
/// caller without a token sees 401 first.
async fn not_found() -> Response {
    StatusCode::NOT_FOUND.into_response()
}

/// Echoes the origin of a page that may read the answer, sets the
/// allow-methods/headers + `nosniff`, and answers `OPTIONS` with a bare `204`.
async fn cors_middleware(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request,
    next: Next,
) -> Response {
    let own_page = ctx.core.sent_by_own_page(peer, req.headers());
    let reader = req.headers().get(ORIGIN).filter(|_| own_page).cloned();
    let mut resp = if req.method() == Method::OPTIONS {
        (StatusCode::NO_CONTENT, Body::empty()).into_response()
    } else {
        next.run(req).await
    };
    apply_cors_headers(resp.headers_mut(), reader);
    resp
}

fn apply_cors_headers(headers: &mut HeaderMap, reader: Option<HeaderValue>) {
    if let Some(origin) = reader {
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    headers.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, PUT, PATCH, DELETE, OPTIONS"),
    );
    headers.insert(
        ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Content-Type, Authorization"),
    );
    headers.insert(
        HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
}

/// The per-chat lifecycle and action routes under `/api/chats`, with the worktree routes.
fn chat_routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .merge(routes::catch_up::router())
        .merge(routes::chats::router())
        .merge(routes::chat_discard::router())
        .merge(routes::worktree::router())
        .layer(from_fn(finish_changes))
        .merge(routes::chat_commands::router())
        .merge(routes::chat_fork::router())
        .merge(routes::chat_create::router())
        .merge(routes::task_sessions::router())
        .merge(routes::chat_native_session::router())
        .merge(routes::chat_side_chat::router())
        .merge(routes::chat_continue::router())
        .merge(routes::chat_read::router())
        .merge(routes::chat_unattended::router())
        .merge(routes::chat_switch::router())
        .merge(routes::chat_workflow_runs::router())
        .merge(routes::computer::router())
}

fn git_routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .merge(routes::git::router())
        .merge(routes::git_remotes::router())
        .merge(routes::git_write::router())
        .merge(routes::git_chat::router())
        .layer(from_fn(finish_changes))
}

fn credential_routes(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    Router::new()
        .merge(routes::automation_admin::router())
        .merge(routes::automation_credentials_github::router())
        .merge(routes::credentials::router(ctx))
        .merge(routes::env_keys::router(ctx))
}

fn http_routes(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    Router::new()
        .merge(routes::restart::router(ctx).merge(routes::quit::router()))
        .route("/health", get(routes::health::get_health))
        .merge(routes::auth::router())
        .merge(routes::device::router())
        .merge(routes::projects::router())
        .merge(routes::project_bots::router())
        .merge(routes::private_forks::router())
        .merge(routes::session_moves::router())
        .merge(routes::tags::router())
        .merge(routes::turn_bookmarks::router())
        .merge(routes::settings::router().merge(routes::older_stores::router()))
        .merge(crate::external_mcp::clients::router(ctx))
        .merge(routes::commands::router())
        .merge(routes::artifact_drafts::router())
        .merge(routes::files::router())
        .merge(routes::recent_folders::router())
        .merge(routes::search::router())
        .merge(git_routes())
        .merge(routes::attachments::router())
        .merge(chat_routes())
        .merge(routes::tool_images::router())
        .merge(routes::session_changes::router())
        .merge(routes::agent_outbox::router())
        .merge(routes::context::router())
        .merge(routes::worktree_offer::router())
        .merge(routes::chat_recovery::router())
        .merge(routes::session_transcripts::router())
        .merge(routes::external_sessions::router())
        .merge(routes::background_tasks::router())
        .merge(routes::delegated_tasks::router())
        .merge(routes::html_previews::router())
        .merge(routes::workspace_html::router())
        .merge(routes::adapters::router())
        .merge(routes::adapter_catalog::router())
        .merge(routes::skills_cli::router())
        .merge(routes::skills_registry::router())
        .merge(routes::suggestions::router())
        .merge(routes::setup_advisor::router())
        .merge(routes::quota::router())
        .merge(routes::cli_update::router())
        // Launch (per-project process control), tunnel and per-port tunnels
        // (cloudflared), and the LSP language-status endpoint.
        .merge(routes::launch::router())
        .merge(routes::tunnel::router())
        .merge(routes::tunnel_ports::router())
        .merge(routes::lsp_routes::router())
        // Automations v2. All behind auth EXCEPT the webhook ingress,
        // which middleware/auth.rs exempts by path (HMAC-verified instead).
        .merge(routes::automations::router())
        .merge(routes::cleanup::router())
        .merge(credential_routes(ctx))
        .merge(routes::automation_webhook::router())
        // Standalone notifications for work launched outside a chat/run (e.g.
        // an ask_agent-spawned CLI session). Behind auth like everything
        // above, but loopback callers reach it with no token (middleware/auth.rs).
        .merge(routes::notifications::router())
}
