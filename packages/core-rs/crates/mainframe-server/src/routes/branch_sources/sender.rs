use super::{
    cloud::{Cloud, Failure, Offer},
    health::{Health, inspect},
};
use crate::ctx::AppCtx;
use mainframe_branch_channel::{Channel, answer};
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
    if !ended {
        watch(&ctx, &cloud, &source).await;
    }
    while !finish(&ctx, &cloud, &source).await {
        tokio::time::sleep(TICK).await;
    }
}

/// Serves viewers until the share must end, or Cloud says it is gone.
async fn watch(ctx: &Weak<AppCtx>, cloud: &Cloud, source: &Arc<Source>) {
    let mut peers = HashMap::new();
    let mut tasks = JoinSet::new();
    let mut seen = None;
    loop {
        while let Some(done) = tasks.try_join_next() {
            if done.is_ok_and(|end| end) {
                return;
            }
        }
        peers.retain(|_, peer: &mut tokio::task::AbortHandle| !peer.is_finished());
        let Some(app) = ctx.upgrade() else { return };
        let health = inspect(&app, source, &mut seen, false).await;
        drop(app);
        match health {
            Health::End => return,
            Health::Retry => {
                tokio::time::sleep(TICK).await;
                continue;
            }
            Health::Live(_) => {}
        }
        match cloud.pending(source).await {
            Ok(offers) => {
                for offer in offers {
                    peers.entry(offer.connection_id.clone()).or_insert_with(|| {
                        tasks.spawn(connect(ctx.clone(), cloud.clone(), source.clone(), offer))
                    });
                }
            }
            Err(Failure::Gone) => return,
            Err(_) => tasks.abort_all(),
        }
        tokio::time::sleep(TICK).await;
    }
}

/// Records the end, asks Cloud to end the share, then forgets it. False means try again.
async fn finish(ctx: &Weak<AppCtx>, cloud: &Cloud, source: &Arc<Source>) -> bool {
    let Some(app) = ctx.upgrade() else {
        return true;
    };
    let db = app.core.db.clone();
    drop(app);
    let (id, ticket) = (source.source_id.clone(), source.ticket.clone());
    let marked = db
        .call(move |db| branch_sources::end(db.connection(), &id, &ticket))
        .await;
    if marked.is_err()
        || matches!(
            cloud.end(source).await,
            Err(Failure::Unavailable | Failure::Closed)
        )
    {
        return false;
    }
    let (id, ticket) = (source.source_id.clone(), source.ticket.clone());
    db.call(move |db| branch_sources::remove(db.connection(), &id, &ticket))
        .await
        .is_ok()
}

async fn connect(ctx: Weak<AppCtx>, cloud: Cloud, source: Arc<Source>, offer: Offer) -> bool {
    let mut end = false;
    if let Ok((sdp, channel)) = answer(&offer.sdp, cloud.local_service).await {
        if cloud
            .answer(&source, &offer.connection_id, &sdp)
            .await
            .is_ok()
            && channel.opened().await.is_ok()
        {
            end = stream(ctx, &cloud, &source, &offer, &channel).await;
        }
        channel.close().await;
    }
    cloud.close(&source, &offer.connection_id).await;
    end
}

/// True when the share must end for everyone.
async fn stream(
    ctx: Weak<AppCtx>,
    cloud: &Cloud,
    source: &Source,
    offer: &Offer,
    channel: &Channel,
) -> bool {
    let mut last = None;
    let mut seen = None;
    while !channel.is_closed() {
        let Some(app) = ctx.upgrade() else { break };
        let health = inspect(&app, source, &mut seen, true).await;
        drop(app);
        let current = match health {
            Health::Live(Some(current)) => current,
            Health::End => return true,
            Health::Live(None) | Health::Retry => break,
        };
        if cloud.check(source, offer).await.is_err() {
            break;
        }
        if last.as_ref() != Some(&current.revision) {
            let Ok(bytes) = current.bytes() else { break };
            if channel.send(&bytes).await.is_err() {
                break;
            }
            last = Some(current.revision);
        }
        tokio::time::sleep(Duration::from_millis(850)).await;
    }
    false
}

#[cfg(test)]
mod tests;
