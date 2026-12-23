use crate::{
    Failure, PEOPLE, PROJECTS,
    api::{Api, Socket},
    setup::{Link, Links},
    stats::{Report, Stats},
};
use futures_util::{SinkExt, StreamExt};
use reqwest::Method;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use tokio::{
    task::JoinSet,
    time::{MissedTickBehavior, interval, sleep, timeout},
};
use tokio_tungstenite::tungstenite::Message;

/// The worker's pause between two answers to one viewer.
const VIEW: Duration = Duration::from_millis(850);
const PENDING: Duration = Duration::from_secs(2);
const REFRESH: Duration = Duration::from_secs(15);
const EDIT: Duration = Duration::from_secs(30);
/// 32 KiB messages at 1 MiB/s, half of what one share may carry.
const CHUNK: usize = 32 * 1024;
const PACE: Duration = Duration::from_millis(31);

async fn next(socket: &mut Socket) -> Result<Vec<u8>, Failure> {
    loop {
        match socket.next().await.ok_or("stream ended")?? {
            Message::Binary(bytes) => return Ok(bytes.to_vec()),
            Message::Close(_) => return Err("stream closed".into()),
            _ => socket.flush().await?,
        }
    }
}

async fn call(
    api: &Api,
    stats: &Stats,
    kind: &'static str,
    person: Option<usize>,
    path: &str,
    body: Option<Value>,
) -> Result<(), Failure> {
    let method = if body.is_some() {
        Method::POST
    } else {
        Method::GET
    };
    let started = Instant::now();
    api.call(method, person, path, body.as_ref()).await?;
    stats.time(kind, started.elapsed());
    Ok(())
}

/// An open shared conversation in which nothing happens.
async fn quiet(api: Api, stats: Stats, mut link: Link) -> Result<(), Failure> {
    loop {
        let started = Instant::now();
        link.viewer.send(Message::binary(vec![1; 128])).await?;
        next(&mut link.worker).await?;
        let relayed = started.elapsed();
        let check = Some(link.check.clone());
        call(
            &api,
            &stats,
            "share check",
            None,
            "/v1/branch-source",
            check,
        )
        .await?;
        link.worker.send(Message::binary(vec![2; 32])).await?;
        next(&mut link.viewer).await?;
        stats.time("relay, quiet link", relayed);
        sleep(VIEW).await;
    }
}

async fn busy(stats: Stats, link: Link) -> Result<(), Failure> {
    let Link {
        mut worker,
        mut viewer,
        ..
    } = link;
    let epoch = Instant::now();
    let sender = async {
        let mut pace = interval(PACE);
        pace.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                _ = pace.tick() => {
                    let mut bytes = vec![0; CHUNK];
                    bytes[..16].copy_from_slice(&epoch.elapsed().as_nanos().to_be_bytes());
                    worker.send(Message::binary(bytes)).await?;
                }
                message = next(&mut worker) => { message?; }
            }
        }
    };
    let receiver = async {
        loop {
            let bytes = next(&mut viewer).await?;
            let sent = u128::from_be_bytes(bytes[..16].try_into()?);
            let taken = epoch.elapsed().as_nanos().saturating_sub(sent);
            stats.time(
                "relay, busy link",
                Duration::from_nanos(u64::try_from(taken)?),
            );
        }
    };
    tokio::select! { ended = sender => ended, ended = receiver => ended }
}

async fn person(api: Api, stats: Stats, index: usize) -> Result<(), Failure> {
    sleep(REFRESH * index as u32 / PEOPLE as u32).await;
    let issues = format!("/v1/projects/load-{}/issues", index * PROJECTS / PEOPLE);
    let mut refresh = interval(REFRESH);
    let mut edit = interval(EDIT);
    for round in 0.. {
        tokio::select! {
            _ = refresh.tick() => call(&api, &stats, "workspace refresh", Some(index), "/v1/workspace", None).await?,
            _ = edit.tick() => {
                let issue = json!({"title":"Load","requestId":format!("{index}-{round}")});
                call(&api, &stats, "new issue", Some(index), &issues, Some(issue)).await?;
            }
        }
    }
    Ok(())
}

async fn source(api: Api, stats: Stats, body: Value) -> Result<(), Failure> {
    let mut ticks = interval(PENDING);
    loop {
        ticks.tick().await;
        call(
            &api,
            &stats,
            "share source poll",
            None,
            "/v1/branch-source",
            Some(body.clone()),
        )
        .await?;
    }
}

pub(crate) async fn run(api: Api, links: Links, busy_links: usize, duration: Duration) -> Report {
    let stats = Stats::default();
    let mut tasks = JoinSet::new();
    let mut start =
        |kind: &'static str,
         task: futures_util::future::BoxFuture<'static, Result<(), Failure>>| {
            let stats = stats.clone();
            tasks.spawn(async move {
                if let Err(error) = task.await {
                    stats.failure(kind, &error);
                }
            });
        };
    for (index, link) in links.open.into_iter().enumerate() {
        if index < busy_links {
            start("busy link", Box::pin(busy(stats.clone(), link)));
        } else {
            start(
                "quiet link",
                Box::pin(quiet(api.clone(), stats.clone(), link)),
            );
        }
    }
    for index in 0..PEOPLE {
        start(
            "person",
            Box::pin(person(api.clone(), stats.clone(), index)),
        );
    }
    for share in links.shares {
        start(
            "share",
            Box::pin(source(api.clone(), stats.clone(), share.pending())),
        );
    }
    // Every task runs until it fails, so reaching the deadline is the good outcome.
    drop(
        timeout(duration, async {
            while tasks.join_next().await.is_some() {}
        })
        .await,
    );
    let report = stats.report();
    tasks.shutdown().await;
    report
}
