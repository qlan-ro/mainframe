//! Argument parsing and the subcommands answered before daemon logging and
//! service initialization.
//!
//! Every subcommand returns a `Result`; [`Command::run`] is the one place that
//! prints a failure and turns it into the process exit code.

mod daemon_client;
mod pair;
mod status;
mod update;

use std::process::ExitCode;

use mainframe_runtime::config::ConfigError;
use mainframe_runtime::logging::QUIET_STDOUT_ARG;
use mainframe_runtime::spawn_env::SHELL_ENV_RESOLVED_ARG;
use update::UpdateError;

/// What the arguments after the program name ask for.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Invocation {
    /// No arguments, or only the flags the desktop app launches the daemon with.
    Daemon,
    Command(Command),
}

impl Invocation {
    /// Parses the arguments after the program name. Anything that is neither a
    /// subcommand nor a daemon flag is an error, so a typo never boots a daemon.
    pub(crate) fn parse(args: &[String]) -> Result<Self, UsageError> {
        let Some((first, rest)) = args.split_first() else {
            return Ok(Self::Daemon);
        };
        let command = match first.as_str() {
            "--version" | "-v" | "version" => Command::Version,
            "--help" | "-h" => Command::Help,
            "pair" => match rest {
                [] => Command::Pair { code_only: false },
                [flag] if flag == "--code" => Command::Pair { code_only: true },
                [other, ..] => return Err(UsageError(other.clone())),
            },
            "status" => Command::Status,
            "update" => Command::Update(rest.to_vec()),
            _ => {
                return match args.iter().find(|arg| !is_daemon_flag(arg)) {
                    Some(arg) => Err(UsageError(arg.clone())),
                    None => Ok(Self::Daemon),
                };
            }
        };
        Ok(Self::Command(command))
    }
}

fn is_daemon_flag(arg: &str) -> bool {
    arg == SHELL_ENV_RESOLVED_ARG
        || arg == QUIET_STDOUT_ARG
        || crate::sidecar_parent_arg(Some(arg)).is_some()
}

/// An argument that is neither a subcommand nor a daemon flag.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("Unknown argument `{0}`. Run `mainframe --help` for usage.")]
pub(crate) struct UsageError(String);

impl UsageError {
    pub(crate) fn report(&self) -> ExitCode {
        eprintln!("  {self}");
        ExitCode::from(2)
    }
}

/// A subcommand named by the first argument.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Command {
    Version,
    Help,
    Pair { code_only: bool },
    Status,
    Update(Vec<String>),
}

impl Command {
    pub(crate) async fn run(self) -> ExitCode {
        let result = match self {
            Self::Version => {
                println!("mainframe {}", crate::DAEMON_VERSION);
                Ok(())
            }
            Self::Help => {
                print!("{USAGE}");
                Ok(())
            }
            Self::Pair { code_only } => pair::run(code_only).await,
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

const USAGE: &str = "
  mainframe — the Mainframe daemon and its commands

  Usage: mainframe [command | daemon flags]

  With no command, runs the daemon.

  Commands:
    pair                        pair a device with the running daemon
    pair --code                 print a new pairing code and exit
    status                      show the running daemon's health and paired devices
    update                      upgrade a standalone install (see `mainframe update --help`)
    version, --version, -v      print the version
    --help, -h                  print this help

  Daemon flags:
    --quiet-stdout              log to the file only
    --shell-env-resolved        use this process's PATH instead of probing the login shell
    --sidecar-parent-pid=<pid>  stop when the process <pid> is no longer the parent

  Environment:
    MAINFRAME_DATA_DIR          data directory (default: ~/.mainframe)
    DAEMON_PORT                 HTTP and WebSocket port (default: 31415)
";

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
