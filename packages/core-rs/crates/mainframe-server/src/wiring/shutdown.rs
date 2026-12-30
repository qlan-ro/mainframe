use std::future::{Future, IntoFuture};
use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use axum::Extension;
use axum::extract::ConnectInfo;
use futures_util::FutureExt;
use tokio::net::{TcpListener, UnixListener};

pub struct Listeners {
    pub tcp: TcpListener,
    /// Only on a project workspace.
    pub gateway: Option<UnixListener>,
}

impl From<TcpListener> for Listeners {
    fn from(tcp: TcpListener) -> Self {
        Self { tcp, gateway: None }
    }
}

async fn serve_gateway(
    listener: Option<UnixListener>,
    app: axum::Router,
    stopped: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    let Some(listener) = listener else {
        return Ok(());
    };
    // The routes ask for the caller's address, which a Unix socket doesn't have.
    let local = ConnectInfo(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)));
    axum::serve(listener, app.layer(Extension(local)))
        .with_graceful_shutdown(stopped)
        .await
}

pub async fn serve(
    listeners: impl Into<Listeners>,
    app: axum::Router,
    signal: impl Future<Output = ()>,
    cleanup: impl Future<Output = ()>,
) -> std::io::Result<()> {
    let (stop, stopped) = tokio::sync::oneshot::channel();
    let stopped = async { stopped.await.unwrap_or_default() }.boxed().shared();
    let Listeners { tcp, gateway } = listeners.into();
    let gateway = serve_gateway(gateway, app.clone(), stopped.clone());
    let tcp = axum::serve(tcp, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(stopped)
        .into_future();
    let server = async { tokio::try_join!(tcp, gateway).map(|_| ()) };
    finish(server, signal, stop, cleanup).await
}

async fn finish(
    server: impl Future<Output = std::io::Result<()>>,
    signal: impl Future<Output = ()>,
    stop: tokio::sync::oneshot::Sender<()>,
    cleanup: impl Future<Output = ()>,
) -> std::io::Result<()> {
    tokio::pin!(server);
    tokio::select! {
        result = &mut server => {
            cleanup.await;
            result
        }
        () = signal => {
            if stop.send(()).is_err() {
                tracing::warn!("HTTP shutdown receiver closed");
            }
            let (drained, ()) = tokio::join!(
                tokio::time::timeout(Duration::from_secs(1), &mut server),
                cleanup,
            );
            match drained {
                Ok(result) => result,
                Err(_) => {
                    tracing::warn!("HTTP shutdown drain timed out");
                    Ok(())
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "shutdown_tests.rs"]
mod tests;
