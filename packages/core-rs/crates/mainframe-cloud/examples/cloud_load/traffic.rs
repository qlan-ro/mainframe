use crate::{
    Failure, PEOPLE, PROJECTS,
    api::{Api, Socket},
    loops::{self, Pace},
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

pub(crate) async fn call(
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
    let issues = format!("/v1/projects/load-{}/issues", index * PROJECTS / PEOPLE);
    sleep(EDIT * index as u32 / PEOPLE as u32).await;
    let mut edit = interval(EDIT);
    for round in 0.. {
        edit.tick().await;
        let issue = json!({"title":"Load","requestId":format!("{index}-{round}")});
        call(&api, &stats, "new issue", Some(index), &issues, Some(issue)).await?;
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

/// The tasks of one run. Every task runs until it fails.
struct Crowd {
    api: Api,
    stats: Stats,
    tasks: JoinSet<()>,
}

impl Crowd {
    fn start<F>(&mut self, kind: &'static str, task: impl FnOnce(Api, Stats) -> F)
    where
        F: Future<Output = Result<(), Failure>> + Send + 'static,
    {
        let stats = self.stats.clone();
        let task = task(self.api.clone(), stats.clone());
        self.tasks.spawn(async move {
            if let Err(error) = task.await {
                stats.failure(kind, &error);
            }
        });
    }

    fn follow(&mut self, links: Links, busy_links: usize) {
        for (index, link) in links.open.into_iter().enumerate() {
            if index < busy_links {
                self.start("busy link", |_, stats| busy(stats, link));
            } else {
                self.start("quiet link", |api, stats| quiet(api, stats, link));
            }
        }
        for share in links.shares {
            self.start("share", |api, stats| source(api, stats, share.pending()));
        }
    }

    fn work(&mut self, pace: Pace) {
        for index in 0..PEOPLE {
            self.start("person", |api, stats| person(api, stats, index));
            self.start("desktop", |api, stats| {
                loops::desktop(api, stats, index, pace)
            });
        }
        for team in 0..PROJECTS {
            self.start("project change", |api, stats| {
                loops::changes(api, stats, team)
            });
        }
    }
}

pub(crate) async fn run(
    api: Api,
    links: Links,
    busy_links: usize,
    pace: Pace,
    duration: Duration,
) -> Report {
    let mut crowd = Crowd {
        api,
        stats: Stats::default(),
        tasks: JoinSet::new(),
    };
    crowd.follow(links, busy_links);
    crowd.work(pace);
    // Reaching the deadline is the good outcome.
    drop(
        timeout(duration, async {
            while crowd.tasks.join_next().await.is_some() {}
        })
        .await,
    );
    let report = crowd.stats.report(duration);
    crowd.tasks.shutdown().await;
    report
}
