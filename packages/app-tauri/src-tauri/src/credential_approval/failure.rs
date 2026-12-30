//! Why a request could not be opened or approved. Rejections reach the page as
//! `{ code, message }`; the page branches on `code` and writes its own text.

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Failure {
    /// The daemon's own code, passed on.
    #[error("The worker refused: {0}.")]
    Refused(String),
    #[error("The worker did not answer.")]
    Unreachable,
    #[error("The worker has no credential store.")]
    NotOffered,
    #[error("This worker is not known on this Mac.")]
    UnknownWorker,
    #[error("This worker has to be paired again.")]
    NotPaired,
    #[error("A project worker has no credentials.")]
    ProjectWorker,
    #[error("The worker is reached without encryption.")]
    Insecure,
    #[error("Another key controls this worker.")]
    OtherKey,
    #[error("The answer came from another worker.")]
    OtherWorker,
    #[error("The request contains something this app cannot show.")]
    NotShowable,
    #[error("The request changed after it was shown.")]
    Changed,
    #[error("The signing key could not be read from the keychain.")]
    Keychain,
    #[error("The record of this Mac's workers could not be used.")]
    Records,
    #[error("Requests are approved in Mainframe on a Mac.")]
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    MacOnly,
    #[error("Another request is open.")]
    AlreadyOpen,
    #[error("No such request is open.")]
    NotOpen,
    #[error("The request was not on screen long enough.")]
    TooSoon,
    #[error("The request needs a value.")]
    ValueMissing,
    #[error("The approval window could not be opened.")]
    Window,
}

impl Failure {
    pub fn code(&self) -> &str {
        match self {
            Self::Refused(code) => code,
            Self::Unreachable => "unreachable",
            Self::NotOffered => "not_offered",
            Self::UnknownWorker => "unknown_worker",
            Self::NotPaired => "not_paired",
            Self::ProjectWorker => "project_worker",
            Self::Insecure => "insecure_transport",
            Self::OtherKey => "other_key",
            Self::OtherWorker => "other_worker",
            Self::NotShowable => "not_showable",
            Self::Changed => "request_changed",
            Self::Keychain => "app_keychain_unavailable",
            Self::Records => "worker_records_unavailable",
            Self::MacOnly => "mac_only",
            Self::AlreadyOpen => "already_open",
            Self::NotOpen => "not_open",
            Self::TooSoon => "too_soon",
            Self::ValueMissing => "value_missing",
            Self::Window => "window_unavailable",
        }
    }

    /// Whether the same request can still be approved after this.
    pub fn is_final(&self) -> bool {
        match self {
            Self::Refused(code) => !matches!(
                code.as_str(),
                "invalid_value" | "value_missing" | "keychain_locked" | "keychain_unavailable"
            ),
            Self::Unreachable | Self::Keychain | Self::TooSoon | Self::ValueMissing => false,
            _ => true,
        }
    }
}

impl serde::Serialize for Failure {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut out = serializer.serialize_struct("Failure", 3)?;
        out.serialize_field("code", self.code())?;
        out.serialize_field("message", &self.to_string())?;
        out.serialize_field("final", &self.is_final())?;
        out.end()
    }
}
