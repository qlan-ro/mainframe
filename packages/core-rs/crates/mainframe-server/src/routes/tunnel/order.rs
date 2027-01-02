//! Starts and stops run to their end, and a stop wins over the starts asked for before it.

use std::sync::atomic::AtomicBool;

use super::*;

/// What clients asked of the daemon's tunnel, beside what it does now.
#[derive(Default)]
pub(crate) struct TunnelSwitch {
    /// A client started or stopped it, so the boot leaves it alone.
    pub(crate) decided: AtomicBool,
    /// Its start at boot failed and will be tried again.
    pub(crate) waiting: AtomicBool,
    /// How often a client stopped it. Held while a stop or the end of a start is at work.
    pub(super) stops: tokio::sync::Mutex<u64>,
}

/// Runs `work` to its end even when the caller goes away, as one that came through the tunnel
/// does the moment it closes.
pub(super) async fn to_the_end(work: impl Future<Output = Response> + Send + 'static) -> Response {
    tokio::spawn(work).await.unwrap_or_else(|error| {
        tracing::error!(%error, "a tunnel request failed");
        fail(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The tunnel request failed",
        )
    })
}

pub(super) fn turned_off() -> Response {
    fail(StatusCode::CONFLICT, "Remote access was turned off")
}

/// Saves the tunnel now open at `url` as on, or closes it when a stop came after `stops`.
pub(super) async fn keep_open(
    ctx: &AppCtx,
    stops: u64,
    url: String,
    config: PartialMainframeConfig,
    store: &impl TunnelConfigStore,
) -> Response {
    let latest = ctx.infra.tunnel_switch.stops.lock().await;
    if *latest != stops {
        let manager = &ctx.infra.tunnel_manager;
        if manager.get_url("daemon").as_deref() == Some(&url) {
            manager.stop("daemon").await;
        }
        return turned_off();
    }
    ctx.infra
        .tunnel_switch
        .decided
        .store(true, Ordering::Relaxed);
    ctx.set_tunnel_url(Some(url.clone()));
    let mut data = Map::new();
    data.insert("url".to_string(), json!(url));
    report_save(&mut data, store.save(config).await);
    ok(Value::Object(data))
}
