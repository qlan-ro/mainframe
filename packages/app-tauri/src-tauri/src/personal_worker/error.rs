//! Errors returned to the renderer as `{ code, message }`. Messages never carry
//! raw SSH output, tokens, pairing codes or remote logs.

use serde::ser::SerializeStruct;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum WorkerError {
    #[error("Enter the server as host or user@host.")]
    InvalidTarget,
    #[error("A worker label must be 1 to 64 printable characters.")]
    InvalidLabel,
    #[error("This worker is not set up on this Mac.")]
    UnknownWorker,
    #[error("Personal workers over SSH need macOS or Linux.")]
    Unsupported,
    #[error("The server's host key is not trusted yet. Connect once with ssh in Terminal and verify it first.")]
    HostKeyNotTrusted,
    #[error("SSH key login failed. Mainframe never asks for a password; set up key login first.")]
    KeyLoginFailed,
    #[error("The server could not be reached over SSH.")]
    HostUnreachable,
    #[error("The SSH command failed.")]
    SshFailed,
    #[error("Use your own login on the server, not root.")]
    RootLogin,
    #[error("The server must run Linux on x86_64 or arm64.")]
    UnsupportedHost,
    #[error(
        "This server’s Linux is too old for Mainframe, or it lacks a library Mainframe needs."
    )]
    CannotRun,
    #[error("An unfinished Mainframe {0} release folder exists on the server. Remove it from the worker’s releases folder and retry.")]
    IncompleteRelease(String),
    #[error("The server could not finish this step ({0}).")]
    Remote(String),
    #[error("Mainframe {0} has no standalone Linux release on GitHub.")]
    ReleaseNotFound(String),
    #[error("The release download could not be verified, so nothing was installed.")]
    ReleaseUnverifiable,
    #[error("The release download did not match its published digest, so nothing was installed.")]
    DigestMismatch,
    #[error("Downloading the release failed.")]
    DownloadFailed,
    #[error("Could not open a private connection to the worker on this Mac.")]
    ForwardFailed,
    #[error("The worker answering on the server is not the one Mainframe installed.")]
    ListenerNotVerified,
    #[error("The worker did not answer through the SSH connection.")]
    WorkerUnreachable,
    #[error("The worker on this server lets local programs in without signing in, so Mainframe will not use it. Stop it (its process id is in ~/.mainframe-personal-worker/run/daemon.pid) and set it up again with a Mainframe release that requires authentication.")]
    InsecureWorker,
    #[error("The worker did not issue a pairing code.")]
    PairingFailed,
    #[error("Could not save personal worker settings.")]
    Storage,
    #[error("The server needs curl and a POSIX shell to run the provider's official installer.")]
    InstallerUnavailable,
    #[error("The provider's official installer did not finish. Its log is in the worker’s logs folder on the server.")]
    ProviderInstallFailed,
    #[error("Could not open a sign-in terminal for this worker.")]
    SignInUnavailable,
    #[error(
        "This Mainframe release has no project worker for Linux. Update Mainframe, then retry."
    )]
    NoGateway,
    #[error("A newer Mainframe release ran on this worker last, and its files are no longer on the server. Update Mainframe, then retry.")]
    NewerRelease,
    #[error("The project worker’s Cloud registration is missing or invalid.")]
    InvalidWorkspace,
}

impl WorkerError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidTarget => "invalid-target",
            Self::InvalidLabel => "invalid-label",
            Self::UnknownWorker => "unknown-worker",
            Self::Unsupported => "unsupported-platform",
            Self::HostKeyNotTrusted => "host-key-not-trusted",
            Self::KeyLoginFailed => "key-login-failed",
            Self::HostUnreachable => "host-unreachable",
            Self::SshFailed => "ssh-failed",
            Self::RootLogin => "root-login",
            Self::UnsupportedHost => "unsupported-host",
            Self::CannotRun => "cannot-run",
            Self::IncompleteRelease(_) => "incomplete-release",
            Self::Remote(_) => "remote-failed",
            Self::ReleaseNotFound(_) => "release-not-found",
            Self::ReleaseUnverifiable => "release-unverifiable",
            Self::DigestMismatch => "digest-mismatch",
            Self::DownloadFailed => "download-failed",
            Self::ForwardFailed => "forward-failed",
            Self::ListenerNotVerified => "listener-not-verified",
            Self::WorkerUnreachable => "worker-unreachable",
            Self::InsecureWorker => "insecure-worker",
            Self::PairingFailed => "pairing-failed",
            Self::Storage => "storage-failed",
            Self::InstallerUnavailable => "installer-unavailable",
            Self::ProviderInstallFailed => "provider-install-failed",
            Self::SignInUnavailable => "sign-in-unavailable",
            Self::NoGateway => "no-gateway",
            Self::NewerRelease => "newer-release",
            Self::InvalidWorkspace => "invalid-workspace",
        }
    }
}

impl serde::Serialize for WorkerError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut out = serializer.serialize_struct("WorkerError", 2)?;
        out.serialize_field("code", self.code())?;
        out.serialize_field("message", &self.to_string())?;
        out.end()
    }
}
