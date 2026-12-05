//! Subcommands answered before daemon logging and service initialization.
//!
//! Every subcommand returns a `Result`; [`Command::run`] is the one place that
//! prints a failure and turns it into the process exit code.

mod daemon_client;
mod pair;
mod status;
mod update;

use std::process::ExitCode;

use mainframe_runtime::config::ConfigError;
use update::UpdateError;

/// A subcommand named by the first argument. Any other first argument starts
/// the daemon.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Command {
    Version,
    Pair,
    Status,
    Update(Vec<String>),
}

impl Command {
    /// Parses the arguments after the program name.
    pub(crate) fn parse(args: &[String]) -> Option<Self> {
        let (first, rest) = args.split_first()?;
        match first.as_str() {
            "--version" | "-v" | "version" => Some(Self::Version),
            "pair" => Some(Self::Pair),
            "status" => Some(Self::Status),
            "update" => Some(Self::Update(rest.to_vec())),
            _ => None,
        }
    }

    pub(crate) async fn run(self) -> ExitCode {
        let result = match self {
            Self::Version => {
                println!("mainframe {}", crate::DAEMON_VERSION);
                Ok(())
            }
            Self::Pair => pair::run().await,
            Self::Status => status::run().await,
            Self::Update(argv) => update::run(&argv).await.map_err(CliError::from),
        };
        match result {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("  {err}");
                ExitCode::FAILURE
            }
        }
    }
}

/// Why a subcommand stopped. The text is what the command prints.
#[derive(Debug, thiserror::Error)]
pub(crate) enum CliError {
    #[error("Cannot read config: {0}")]
    Config(#[from] ConfigError),
    #[error("Could not create an HTTP client: {0}")]
    HttpClient(#[source] reqwest::Error),
    #[error("Cannot reach daemon at {base_url}. Is it running?")]
    Unreachable { base_url: String },
    /// The daemon answered, but with an error status or a body this CLI
    /// cannot read.
    #[error("{action} failed: {message}")]
    Daemon {
        action: &'static str,
        message: String,
    },
    #[error("Pairing code expired. Run `mainframe pair` to try again.")]
    PairingExpired,
    #[error(transparent)]
    Update(#[from] UpdateError),
}

#[cfg(test)]
#[path = "mod_tests.rs"]
mod tests;
