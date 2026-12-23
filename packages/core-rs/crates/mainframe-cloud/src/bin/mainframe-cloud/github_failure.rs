//! Logs why a GitHub call failed. An error's own text can hold URLs, and an answer can hold codes
//! and tokens, so only fixed words and the status code are written.

use crate::identity::unavailable;
use mainframe_cloud::ApiError;
use reqwest::StatusCode;
use std::{error::Error, io};

#[derive(Clone, Copy)]
pub(crate) enum Call {
    DeviceCode,
    AccessToken,
    Profile,
}

impl Call {
    fn name(self) -> &'static str {
        match self {
            Self::DeviceCode => "device_code",
            Self::AccessToken => "access_token",
            Self::Profile => "profile",
        }
    }

    /// No usable answer arrived.
    pub(crate) fn failed(self, error: &reqwest::Error) -> ApiError {
        self.report(reason(error), None)
    }

    pub(crate) fn status(self, status: StatusCode) -> ApiError {
        self.report("status", Some(status.as_u16()))
    }

    /// The answer was readable, but its content is not what the sign-in needs.
    pub(crate) fn unexpected(self) -> ApiError {
        self.report("unexpected_answer", None)
    }

    fn report(self, reason: &'static str, status: Option<u16>) -> ApiError {
        tracing::warn!(call = self.name(), reason, status, "GitHub call failed");
        unavailable()
    }
}

pub(crate) fn reason(error: &reqwest::Error) -> &'static str {
    if error.is_timeout() {
        "timeout"
    } else if error.is_dns() {
        "dns"
    } else if is_tls(error) {
        "tls"
    } else if error.is_connect() {
        "connect"
    } else if error.is_decode() {
        "unreadable_answer"
    } else {
        "interrupted"
    }
}

fn is_tls(error: &reqwest::Error) -> bool {
    let mut next = error.source();
    while let Some(error) = next {
        if error.is::<rustls::Error>() {
            return true;
        }
        // `source` of an I/O error skips the error it wraps.
        next = match error
            .downcast_ref::<io::Error>()
            .and_then(io::Error::get_ref)
        {
            Some(wrapped) => Some(wrapped),
            None => error.source(),
        };
    }
    false
}
