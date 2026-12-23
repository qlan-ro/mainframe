//! Load for `deploy/cloud/load-check.sh`. Relay bytes are opaque to Cloud, so plain ones will do.
mod api;
mod setup;
mod stats;
mod traffic;

use mainframe_cloud::{CloudStore, VerifiedMember};
use std::{env, io::Write, path::Path, time::Duration};

pub(crate) type Failure = Box<dyn std::error::Error + Send + Sync>;

pub(crate) const PEOPLE: usize = 100;
pub(crate) const PROJECTS: usize = 10;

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
    Ok(())
}

async fn run(url: &str, tokens: &str) -> Result<(), Failure> {
    let tokens = std::fs::read_to_string(tokens)?;
    let api = api::Api::new(url, tokens.lines().map(str::to_owned).collect())?;
    let idle = number("LOAD_IDLE_LINKS", 200)?;
    let busy = number("LOAD_BUSY_LINKS", 5)?;
    let duration = Duration::from_secs(number("LOAD_SECONDS", 35)? as u64);
    let links = setup::prepare(&api, idle + busy).await?;
    let report = traffic::run(api, links, busy, duration).await;
    writeln!(
        std::io::stdout(),
        "{PEOPLE} people, {idle} quiet and {busy} busy links ({} sockets), {} s\n{report}",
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
