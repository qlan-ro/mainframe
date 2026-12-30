use super::{
    cloud::{Cloud, Failure},
    health::{Ending, Health, inspect},
    title::ListedTitle,
};
use crate::ctx::AppCtx;
use mainframe_branch_channel::{Channel, Device, Grant, Kind, Side, transcript::Snapshot};
use mainframe_db::branch_sources::{self, Source};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Weak};
use std::time::Duration;
use tokio::task::JoinSet;

const TICK: Duration = Duration::from_secs(2);

pub(super) fn start(ctx: Weak<AppCtx>, cloud: Cloud) {
    tokio::spawn(async move {
        let mut sources = HashMap::new();
        let mut tasks = JoinSet::new();
        loop {
            let Some(app) = ctx.upgrade() else { break };
            if let Ok(rows) = app.core.db.call(listed).await {
                let mut keep = HashSet::new();
                for (s, ended) in rows
                    .into_iter()
                    .filter(|(s, _)| s.endpoint == cloud.endpoint)
                {
                    keep.insert(s.ticket.clone());
                    sources.entry(s.ticket.clone()).or_insert_with(|| {
                        tasks.spawn(serve(ctx.clone(), cloud.clone(), Arc::new(s), ended))
                    });
                }
                sources.retain(|key, handle| {
                    if !keep.contains(key) {
                        handle.abort();
                        return false;
                    }
                    !handle.is_finished()
                });
            }
            drop(app);
            while tasks.try_join_next().is_some() {}
            tokio::time::sleep(TICK).await;
        }
    });
}

fn listed(
    db: &mainframe_db::DatabaseManager,
) -> Result<Vec<(Source, bool)>, mainframe_db::DbError> {
    let conn = db.connection();
    let live = branch_sources::list(conn)?.into_iter().map(|s| (s, false));
    let ending = branch_sources::ending(conn)?.into_iter().map(|s| (s, true));
    Ok(live.chain(ending).collect())
}

async fn serve(ctx: Weak<AppCtx>, cloud: Cloud, source: Arc<Source>, ended: bool) {
    let ending = if ended {
        Ending::Stopped
    } else {
        watch(&ctx, &cloud, &source).await
    };
    while !finish(&ctx, &cloud, &source, ending).await {
        tokio::time::sleep(TICK).await;
    }
}

/// Serves viewers until the share must end, or Cloud says it is gone.
async fn watch(ctx: &Weak<AppCtx>, cloud: &Cloud, source: &Arc<Source>) -> Ending {
    let mut peers = HashMap::new();
    let mut tasks = JoinSet::new();
    let mut seen = None;
    let mut title = ListedTitle::of(source);
    loop {
        while let Some(done) = tasks.try_join_next() {
            if let Ok(Some(ending)) = done {
                return ending;
            }
        }
        peers.retain(|_, peer: &mut tokio::task::AbortHandle| !peer.is_finished());
        let Some(app) = ctx.upgrade() else {
            return Ending::Stopped;
        };
        if matches!(enabled(&app, source).await, Ok(false)) {
            return Ending::Stopped;
        }
        let health = inspect(&app, source, &mut seen, false).await;
        let dir = app.core.data_dir.clone();
        drop(app);
        match health {
            Health::End(ending) => return ending,
            Health::Retry => {
                tokio::time::sleep(TICK).await;
                continue;
            }
            Health::Live(Some(frame)) => title.wants(frame.listed),
            Health::Live(None) => {}
        }
        match cloud.pending(source, &dir).await {
            Ok(offers) => {
                title.send(ctx, cloud, source).await;
                for offer in offers.into_iter().take(64) {
                    peers.entry(offer.connection_id.clone()).or_insert_with(|| {
                        tasks.spawn(connect(ctx.clone(), cloud.clone(), source.clone(), offer))
                    });
                }
            }
            Err(Failure::Gone) => return Ending::Stopped,
            Err(_) => tasks.abort_all(),
        }
        tokio::time::sleep(TICK).await;
    }
}

/// Records the end, asks Cloud to end the share, then forgets it. False means try again.
/// An end recorded earlier keeps its own reason.
async fn finish(ctx: &Weak<AppCtx>, cloud: &Cloud, source: &Arc<Source>, ending: Ending) -> bool {
    let Some(app) = ctx.upgrade() else {
        return true;
    };
    let db = app.core.db.clone();
    drop(app);
    let (id, ticket) = (source.source_id.clone(), source.ticket.clone());
    let marked = db
        .call(move |db| branch_sources::end(db.connection(), &id, &ticket, ending.reason()))
        .await;
    let Ok(reason) = marked else {
        return false;
    };
    if matches!(
        cloud.end(source, reason.as_deref()).await,
        Err(Failure::Unavailable | Failure::Closed)
    ) {
        return false;
    }
    let (id, ticket) = (source.source_id.clone(), source.ticket.clone());
    db.call(move |db| branch_sources::remove(db.connection(), &id, &ticket))
        .await
        .is_ok()
}

async fn connect(
    ctx: Weak<AppCtx>,
    cloud: Cloud,
    source: Arc<Source>,
    offer: Grant,
) -> Option<Ending> {
    if offer.binding.kind != Kind::Share || offer.binding.source_id != source.source_id {
        return None;
    }
    let app = ctx.upgrade()?;
    let Ok(device) = Device::load(&app.core.data_dir).await else {
        return None;
    };
    drop(app);
    let mut channel = match device.connect(&cloud.endpoint, &offer, Side::Owner).await {
        Ok(channel) => channel,
        Err(mainframe_branch_channel::Error::Unverified(_)) => {
            tracing::info!("viewer device waits for confirmation");
            return None;
        }
        Err(_) => return None,
    };
    stream(ctx, &cloud, &source, &offer, &mut channel).await
}

async fn enabled(app: &AppCtx, source: &Source) -> Result<bool, mainframe_db::DbError> {
    let ticket = source.ticket.clone();
    app.core
        .db
        .call(move |db| {
            Ok(branch_sources::list(db.connection())?
                .iter()
                .any(|s| s.ticket == ticket))
        })
        .await
}

/// Why the share must end for everyone, or `None` when only this viewer left.
async fn stream(
    ctx: Weak<AppCtx>,
    cloud: &Cloud,
    source: &Source,
    offer: &Grant,
    channel: &mut Channel,
) -> Option<Ending> {
    let mut last = Snapshot::default();
    let mut seen = None;
    while let Ok(request) = channel.request().await {
        let Some(app) = ctx.upgrade() else { break };
        let health = inspect(&app, source, &mut seen, true).await;
        let current = match health {
            Health::Live(Some(current)) => current,
            Health::End(ending) => return Some(ending),
            Health::Live(None) | Health::Retry => break,
        };
        if cloud.check(source, offer).await.is_err()
            || !matches!(enabled(&app, source).await, Ok(true))
        {
            break;
        }
        drop(app);
        match channel
            .confirm_current(&last, &request, &current.revision)
            .await
        {
            Err(_) => break,
            Ok(true) => {}
            Ok(false) => {
                let Ok(bytes) = current.bytes() else { break };
                if channel.respond(&mut last, request, &bytes).await.is_err() {
                    break;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(850)).await;
    }
    None
}

#[cfg(test)]
mod tests;
