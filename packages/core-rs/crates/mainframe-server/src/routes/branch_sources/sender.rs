use super::{
    cloud::{Cloud, Failure, Offer},
    frame,
};
use crate::ctx::AppCtx;
use mainframe_branch_channel::{Channel, answer};
use mainframe_db::branch_sources::{self, Source};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Weak};
use std::time::Duration;
use tokio::task::JoinSet;

pub(super) fn start(ctx: Weak<AppCtx>, cloud: Cloud) {
    tokio::spawn(async move {
        let mut sources = HashMap::new();
        let mut tasks = JoinSet::new();
        loop {
            let Some(app) = ctx.upgrade() else { break };
            if let Ok(rows) = app
                .core
                .db
                .call(|db| branch_sources::list(db.connection()))
                .await
            {
                let mut keep = HashSet::new();
                for s in rows.into_iter().filter(|s| s.endpoint == cloud.endpoint) {
                    keep.insert(s.ticket.clone());
                    sources.entry(s.ticket.clone()).or_insert_with(|| {
                        tasks.spawn(serve(ctx.clone(), cloud.clone(), Arc::new(s)))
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
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
}

async fn serve(ctx: Weak<AppCtx>, cloud: Cloud, source: Arc<Source>) {
    let mut peers = HashMap::new();
    let mut tasks = JoinSet::new();
    loop {
        while tasks.try_join_next().is_some() {}
        peers.retain(|_, peer: &mut tokio::task::AbortHandle| !peer.is_finished());
        match cloud.pending(&source).await {
            Ok(offers) => {
                for offer in offers {
                    peers.entry(offer.connection_id.clone()).or_insert_with(|| {
                        tasks.spawn(connect(ctx.clone(), cloud.clone(), source.clone(), offer))
                    });
                }
            }
            Err(Failure::Gone) => {
                if let Some(app) = ctx.upgrade() {
                    /* expected */
                    let _ = app
                        .core
                        .db
                        .call(move |db| {
                            branch_sources::remove(
                                db.connection(),
                                &source.source_id,
                                &source.ticket,
                            )
                        })
                        .await;
                }
                return;
            }
            Err(_) => tasks.abort_all(),
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

async fn connect(ctx: Weak<AppCtx>, cloud: Cloud, source: Arc<Source>, offer: Offer) {
    if let Ok((sdp, channel)) = answer(&offer.sdp, cloud.local_service).await {
        if cloud
            .answer(&source, &offer.connection_id, &sdp)
            .await
            .is_ok()
            && channel.opened().await.is_ok()
        {
            stream(ctx, &cloud, &source, &offer, &channel).await;
        }
        channel.close().await;
    }
    cloud.close(&source, &offer.connection_id).await;
}

async fn stream(
    ctx: Weak<AppCtx>,
    cloud: &Cloud,
    source: &Source,
    offer: &Offer,
    channel: &Channel,
) {
    let mut last = None;
    while !channel.is_closed() {
        let Some(app) = ctx.upgrade() else { break };
        let Ok(current) = frame::snapshot(&app, &source.chat_id, None, Some(&source.title)).await
        else {
            break;
        };
        drop(app);
        if !current.reviewed(source) || cloud.check(source, offer).await.is_err() {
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
}
