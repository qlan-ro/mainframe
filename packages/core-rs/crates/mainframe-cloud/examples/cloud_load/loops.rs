//! What one visible desktop asks Cloud about its shared projects while nobody touches it.
use crate::{
    Failure, PEOPLE, PROJECTS, PROJECTS_EACH,
    api::Api,
    stats::{LOOP, Stats},
    traffic::call,
};
use reqwest::Method;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
use tokio::time::{MissedTickBehavior, interval, sleep};

#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Pace {
    /// Every loop asks about every project on its own interval.
    Intervals,
    /// Only a project whose revision moved is read again.
    Revisions,
}

/// Paths under a project and their interval. Hand-offs come first: they never wait.
const LOOPS: [(&[&str], u64); 4] = [
    (&["handoffs"], 15),
    (&["shares"], 10),
    (&["artifacts", "artifacts/reviews"], 30),
    (&["shared-bots", "shared-bots?removed=true"], 15),
];
/// Each of the first three loops also read the members for itself.
const WITH_MEMBERS: usize = 3;
const AWAY: Duration = Duration::from_secs(60);
const TICK: Duration = Duration::from_secs(5);
const CHANGE: Duration = Duration::from_secs(30);

fn project(team: usize, number: usize) -> String {
    if number == 0 {
        format!("/v1/projects/load-{team}")
    } else {
        format!("/v1/projects/load-{team}-{number}")
    }
}

struct Desktop {
    api: Api,
    stats: Stats,
    person: usize,
}

impl Desktop {
    async fn read(&self, project: &str, paths: &[&str]) -> Result<(), Failure> {
        for path in paths {
            let path = format!("{project}/{path}");
            call(&self.api, &self.stats, LOOP, Some(self.person), &path, None).await?;
        }
        Ok(())
    }

    async fn workspace(&self, known: &str) -> Result<Value, Failure> {
        let path = format!("/v1/workspace?revision={known}");
        let started = Instant::now();
        let person = Some(self.person);
        let answer = self.api.call(Method::GET, person, &path, None).await?;
        self.stats.time("workspace refresh", started.elapsed());
        Ok(answer)
    }

    async fn on_intervals(&self, team: usize) -> Result<(), Failure> {
        let mut known = String::new();
        let mut ticks = interval(TICK);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        for seconds in (0..).step_by(5) {
            ticks.tick().await;
            if seconds % 15 == 0 {
                known = text(&self.workspace(&known).await?["revision"]);
            }
            for number in 0..PROJECTS_EACH {
                let project = project(team, number);
                for (index, (paths, every)) in LOOPS.iter().enumerate() {
                    if seconds % every != 0 {
                        continue;
                    }
                    self.read(&project, paths).await?;
                    if index < WITH_MEMBERS {
                        self.read(&project, &["members"]).await?;
                    }
                }
            }
        }
        Ok(())
    }

    /// The team's own project is on screen. What the first answer names counts as read.
    async fn on_revisions(&self, team: usize) -> Result<(), Failure> {
        let mut known = String::new();
        let mut seen: HashMap<String, (String, Instant)> = HashMap::new();
        let mut ticks = interval(2 * TICK);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            ticks.tick().await;
            let answer = self.workspace(&known).await?;
            known = text(&answer["revision"]);
            for number in 0..PROJECTS_EACH {
                let project = project(team, number);
                let id = project.trim_start_matches("/v1/projects/").to_owned();
                let revision = text(&answer["projectRevisions"][&id]);
                let Some((last, at)) = seen.get(&id) else {
                    seen.insert(id, (revision, Instant::now()));
                    continue;
                };
                if *last == revision {
                    continue;
                }
                self.read(&project, &["handoffs", "members"]).await?;
                if number == 0 || at.elapsed() >= AWAY {
                    for (paths, _) in &LOOPS[1..] {
                        self.read(&project, paths).await?;
                    }
                }
                seen.insert(id, (revision, Instant::now()));
            }
        }
    }
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

pub(crate) async fn desktop(
    api: Api,
    stats: Stats,
    person: usize,
    pace: Pace,
) -> Result<(), Failure> {
    sleep(TICK * person as u32 / PEOPLE as u32).await;
    let team = person * PROJECTS / PEOPLE;
    let desktop = Desktop { api, stats, person };
    match pace {
        Pace::Intervals => desktop.on_intervals(team).await,
        Pace::Revisions => desktop.on_revisions(team).await,
    }
}

/// Now and then someone in the team publishes something in the shared project.
pub(crate) async fn changes(api: Api, stats: Stats, team: usize) -> Result<(), Failure> {
    sleep(CHANGE * team as u32 / PROJECTS as u32).await;
    let owner = Some(team * PEOPLE / PROJECTS);
    let path = format!("{}/shares", project(team, 0));
    let mut ticks = interval(CHANGE);
    for round in 0.. {
        ticks.tick().await;
        let share = json!({"requestId":format!("change-{round}"),"audience":"project",
            "sourceId":format!("branch_change{team:0>8}{round:0>8}")});
        call(&api, &stats, "project change", owner, &path, Some(share)).await?;
    }
    Ok(())
}
