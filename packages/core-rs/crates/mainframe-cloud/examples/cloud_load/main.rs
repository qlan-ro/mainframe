//! Load for `deploy/cloud/load-check.sh`. Relay bytes are opaque to Cloud, so plain ones will do.
mod api;
mod loops;
mod setup;
mod stats;
mod traffic;

use mainframe_cloud::{CloudStore, VerifiedMember};
use std::{env, io::Write, path::Path, time::Duration};

pub(crate) type Failure = Box<dyn std::error::Error + Send + Sync>;

pub(crate) const PEOPLE: usize = 100;
pub(crate) const PROJECTS: usize = 10;
/// Every person's shared projects: the team's own one, and others in which nothing happens.
pub(crate) const PROJECTS_EACH: usize = 20;

fn number(name: &str, default: usize) -> Result<usize, Failure> {
    Ok(env::var(name).map_or(Ok(default), |value| value.parse())?)
}

/// GitHub cannot take part, so the sessions are written before the service starts.
async fn seed(database: &str, tokens: &str) -> Result<(), Failure> {
    let store = CloudStore::open(Path::new(database))?;
    let mut lines = String::new();
    for person in 0..PEOPLE {
        let member = VerifiedMember {
            subject: format!("load:{person}"),
            name: format!("Person {person}"),
            session_id: None,
        };
        let grant = store.sign_in(member).await.map_err(|e| e.message)?;
        let grant = serde_json::to_value(grant)?;
        lines.push_str(grant["accessToken"].as_str().ok_or("no token")?);
        lines.push('\n');
    }
    std::fs::write(tokens, lines)?;
    drop(store);
    seed_projects(database)
}

/// Invitations are limited per minute, so the other projects of each team are written directly.
fn seed_projects(database: &str) -> Result<(), Failure> {
    let mut db = rusqlite::Connection::open(database)?;
    let tx = db.transaction()?;
    for team in 0..PROJECTS {
        for number in 1..PROJECTS_EACH {
            let project = format!("load-{team}-{number}");
            tx.execute(
                "INSERT INTO projects (id, name, created_at) VALUES (?1, ?1, 't')",
                [&project],
            )?;
            for person in team * PEOPLE / PROJECTS..(team + 1) * PEOPLE / PROJECTS {
                let role = if person == team * PEOPLE / PROJECTS {
                    "owner"
                } else {
                    "member"
                };
                tx.execute(
                    "INSERT INTO memberships (id, project_id, user_id, role, created_at)
                     SELECT ?1 || '-' || id, ?1, id, ?2, 't' FROM users WHERE subject = ?3",
                    [project.as_str(), role, &format!("load:{person}")],
                )?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}

async fn run(url: &str, tokens: &str) -> Result<(), Failure> {
    let tokens = std::fs::read_to_string(tokens)?;
    let api = api::Api::new(url, tokens.lines().map(str::to_owned).collect())?;
    let idle = number("LOAD_IDLE_LINKS", 200)?;
    let busy = number("LOAD_BUSY_LINKS", 5)?;
    let duration = Duration::from_secs(number("LOAD_SECONDS", 35)? as u64);
    let pace = match env::var("LOAD_LOOPS").as_deref() {
        Ok("intervals") => loops::Pace::Intervals,
        _ => loops::Pace::Revisions,
    };
    let links = setup::prepare(&api, idle + busy).await?;
    let report = traffic::run(api, links, busy, pace, duration).await;
    writeln!(
        std::io::stdout(),
        "{PEOPLE} people with {PROJECTS_EACH} projects each, {idle} quiet and {busy} busy links ({} sockets), {} s\n{report}",
        2 * (idle + busy),
        duration.as_secs()
    )?;
    if report.failures > 0 {
        return Err("some requests or streams failed".into());
    }
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), Failure> {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["seed", database, tokens] => seed(database, tokens).await,
        ["run", url, tokens] => run(url, tokens).await,
        _ => Err("usage: cloud_load seed DATABASE TOKENS | run URL TOKENS".into()),
    }
}
