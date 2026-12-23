use crate::client_address::Proxies;
use axum::http::HeaderValue;
use mainframe_cloud::{GIB, StorageLimits};
use reqwest::Url;
use std::{
    fmt,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    path::PathBuf,
};
use tracing::Level;

pub(crate) const DATABASE: &str = "MAINFRAME_CLOUD_DATABASE";
pub(crate) const PORT: &str = "MAINFRAME_CLOUD_PORT";
pub(crate) const BIND: &str = "MAINFRAME_CLOUD_BIND";
pub(crate) const QUEUE_PORT: &str = "MAINFRAME_CLOUD_QUEUE_PORT";
pub(crate) const PUBLIC_URL: &str = "MAINFRAME_CLOUD_PUBLIC_URL";
pub(crate) const ORIGINS: &str = "MAINFRAME_CLOUD_ORIGINS";
pub(crate) const CLIENT_ID: &str = "MAINFRAME_CLOUD_GITHUB_CLIENT_ID";
pub(crate) const PROXIES: &str = "MAINFRAME_CLOUD_TRUSTED_PROXIES";
pub(crate) const STORAGE: &str = "MAINFRAME_CLOUD_STORAGE_GIB";
pub(crate) const LOG_LEVEL: &str = "MAINFRAME_CLOUD_LOG_LEVEL";

/// What is wrong with one variable. It never repeats the value.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Problem {
    pub variable: &'static str,
    pub reason: &'static str,
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} {}", self.variable, self.reason)
    }
}

impl std::error::Error for Problem {}

#[derive(Debug)]
pub(crate) struct Config {
    pub database: PathBuf,
    pub listen: SocketAddr,
    pub queue: Option<SocketAddr>,
    pub public_url: String,
    pub origins: Vec<HeaderValue>,
    pub client_id: String,
    pub proxies: Proxies,
    pub storage: StorageLimits,
}

pub(crate) trait Lookup: Fn(&str) -> Option<String> {}
impl<F: Fn(&str) -> Option<String>> Lookup for F {}

fn required(lookup: &impl Lookup, variable: &'static str) -> Result<String, Problem> {
    optional(lookup, variable).ok_or(Problem {
        variable,
        reason: "is not set",
    })
}

fn optional(lookup: &impl Lookup, variable: &str) -> Option<String> {
    lookup(variable)
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

pub(crate) fn database(lookup: &impl Lookup) -> Result<PathBuf, Problem> {
    let path = PathBuf::from(required(lookup, DATABASE)?);
    let reason = if !path.is_absolute() {
        "must be an absolute path"
    } else if path.file_name().is_none() || path.is_dir() {
        "must name a file, not a directory"
    } else if !path.parent().is_some_and(std::path::Path::is_dir) {
        "is in a directory that does not exist"
    } else {
        return Ok(path);
    };
    Err(Problem {
        variable: DATABASE,
        reason,
    })
}

fn port(value: &str, variable: &'static str) -> Result<u16, Problem> {
    value.parse().ok().filter(|port| *port != 0).ok_or(Problem {
        variable,
        reason: "must be a port from 1 to 65535",
    })
}

pub(crate) fn listen(lookup: &impl Lookup) -> Result<SocketAddr, Problem> {
    let address = match optional(lookup, BIND) {
        None => IpAddr::V4(Ipv4Addr::LOCALHOST),
        Some(value) => value.parse().map_err(|_| Problem {
            variable: BIND,
            reason: "must be an IP address",
        })?,
    };
    Ok((address, port(&required(lookup, PORT)?, PORT)?).into())
}

fn queue(lookup: &impl Lookup) -> Result<Option<SocketAddr>, Problem> {
    let Some(value) = optional(lookup, QUEUE_PORT) else {
        return Ok(None);
    };
    let port = port(&value, QUEUE_PORT)?;
    if optional(lookup, PORT) == Some(port.to_string()) {
        return Err(Problem {
            variable: QUEUE_PORT,
            reason: "must differ from MAINFRAME_CLOUD_PORT",
        });
    }
    Ok(Some((Ipv4Addr::LOCALHOST, port).into()))
}

/// `scheme://host[:port]` exactly as a browser would send it, or nothing.
fn origin(value: &str) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    let port = url.port().map(|port| format!(":{port}"));
    let exact = format!(
        "{}://{}{}",
        url.scheme(),
        url.host_str()?,
        port.unwrap_or_default()
    );
    (exact == value && !value.contains('*')).then_some(url)
}

fn is_loopback(url: &Url) -> bool {
    url.host_str().is_some_and(|host| {
        host == "localhost"
            || host.ends_with(".localhost")
            || host
                .trim_matches(['[', ']'])
                .parse::<IpAddr>()
                .is_ok_and(|address| address.is_loopback())
    })
}

fn public_url(lookup: &impl Lookup) -> Result<String, Problem> {
    let problem = |reason| Problem {
        variable: PUBLIC_URL,
        reason,
    };
    let value = required(lookup, PUBLIC_URL)?;
    let url = origin(&value).ok_or_else(|| {
        problem("must be an origin such as https://cloud.example.com, without a path")
    })?;
    match url.scheme() {
        "https" => Ok(value),
        "http" if is_loopback(&url) => Ok(value),
        _ => Err(problem("must use https unless its host is loopback")),
    }
}

fn origins(lookup: &impl Lookup) -> Result<Vec<HeaderValue>, Problem> {
    let problem = |reason| Problem {
        variable: ORIGINS,
        reason,
    };
    required(lookup, ORIGINS)?
        .split(',')
        .map(|value| {
            let value = value.trim();
            let url = origin(value).ok_or_else(|| {
                problem(
                    "must list exact origins such as tauri://localhost, without wildcards or paths",
                )
            })?;
            if url.scheme() == "http" && !is_loopback(&url) {
                return Err(problem("may use http only for loopback origins"));
            }
            value
                .parse()
                .map_err(|_| problem("holds an invalid origin"))
        })
        .collect()
}

fn client_id(lookup: &impl Lookup) -> Result<String, Problem> {
    let value = required(lookup, CLIENT_ID)?;
    if value
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'.')
    {
        return Ok(value);
    }
    Err(Problem {
        variable: CLIENT_ID,
        reason: "must be the client ID of the GitHub OAuth app, not a placeholder",
    })
}

fn proxies(lookup: &impl Lookup) -> Result<Proxies, Problem> {
    let problem = |reason| Problem {
        variable: PROXIES,
        reason,
    };
    match optional(lookup, PROXIES) {
        Some(value) => Proxies::parse(&value).ok_or_else(|| {
            problem("must list proxy addresses or networks such as 10.0.1.0/24, no wider than /8 (IPv6: /29)")
        }),
        None if listen(lookup).is_ok_and(|address| !address.ip().is_loopback()) => Err(problem(
            "is not set, and MAINFRAME_CLOUD_BIND accepts connections from other hosts",
        )),
        None if public_url(lookup).is_ok_and(|url| url.starts_with("https:")) => Err(problem(
            "is not set, and an https MAINFRAME_CLOUD_PUBLIC_URL means a proxy forwards the requests",
        )),
        None => Ok(Proxies::default()),
    }
}

fn storage(lookup: &impl Lookup) -> Result<StorageLimits, Problem> {
    let defaults = StorageLimits::default();
    let Some(value) = optional(lookup, STORAGE) else {
        return Ok(defaults);
    };
    let gib: u32 = value.parse().ok().filter(|gib| *gib > 0).ok_or(Problem {
        variable: STORAGE,
        reason: "must be a whole number of GiB, at least 1",
    })?;
    Ok(StorageLimits {
        service_bytes: u64::from(gib) * GIB,
        ..defaults
    })
}

/// Debug output of the HTTP libraries can hold tokens, so it cannot be turned on.
pub(crate) fn log_level(lookup: &impl Lookup) -> Result<Level, Problem> {
    match optional(lookup, LOG_LEVEL).as_deref() {
        None | Some("info") => Ok(Level::INFO),
        Some("warn") => Ok(Level::WARN),
        Some("error") => Ok(Level::ERROR),
        Some(_) => Err(Problem {
            variable: LOG_LEVEL,
            reason: "must be error, warn or info",
        }),
    }
}

impl Config {
    /// Reports every wrong variable at once.
    pub(crate) fn parse(lookup: impl Lookup) -> Result<Self, Vec<Problem>> {
        let mut problems = Vec::new();
        let database = database(&lookup).map_err(|e| problems.push(e));
        let listen = listen(&lookup).map_err(|e| problems.push(e));
        let queue = queue(&lookup).map_err(|e| problems.push(e));
        let public_url = public_url(&lookup).map_err(|e| problems.push(e));
        let origins = origins(&lookup).map_err(|e| problems.push(e));
        let client_id = client_id(&lookup).map_err(|e| problems.push(e));
        let proxies = proxies(&lookup).map_err(|e| problems.push(e));
        let storage = storage(&lookup).map_err(|e| problems.push(e));
        if let Err(problem) = log_level(&lookup) {
            problems.push(problem);
        }
        let config = (|| {
            Ok(Self {
                database: database?,
                listen: listen?,
                queue: queue?,
                public_url: public_url?,
                origins: origins?,
                client_id: client_id?,
                proxies: proxies?,
                storage: storage?,
            })
        })();
        match config {
            Ok(config) if problems.is_empty() => Ok(config),
            Ok(_) | Err(()) => Err(problems),
        }
    }
}
