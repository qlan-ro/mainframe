#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]
#[cfg(all(feature = "stub-sign-in", not(debug_assertions)))]
compile_error!("`stub-sign-in` lets anyone sign in as anyone. It never goes into a release build.");

mod client_address;
mod commands;
mod config;
mod github;
mod github_failure;
mod identity;
mod limit;
mod request_log;
mod serve;
mod sign_in;
#[cfg(test)]
mod tests;

use std::{env, process::ExitCode};
use tracing::Level;

type Failure = Box<dyn std::error::Error>;

fn lookup(name: &str) -> Option<String> {
    env::var(name).ok()
}

async fn run() -> Result<(), Failure> {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        [] | ["serve"] => {
            let config = config::Config::parse(lookup).map_err(|problems| {
                for problem in &problems {
                    tracing::error!(variable = problem.variable, "{problem}");
                }
                "configuration is missing or unsafe"
            })?;
            serve::run(config).await
        }
        ["health"] => commands::health().await,
        ["backup", rest @ ..] => commands::backup(rest),
        ["check", copy] => commands::check(copy),
        ["restore", copy] => commands::restore(copy),
        _ => Err(commands::USAGE.into()),
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_max_level(config::log_level(&lookup).unwrap_or(Level::INFO))
        .with_ansi(false)
        .init();
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!(%error, "mainframe-cloud stopped");
            ExitCode::FAILURE
        }
    }
}
