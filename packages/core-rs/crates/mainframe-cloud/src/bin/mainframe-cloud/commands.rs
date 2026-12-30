use crate::{Failure, config, config::DATABASE, lookup, request_log};
use chrono::Utc;
use mainframe_cloud::backup;
use std::{
    fs::{self, DirBuilder, File, OpenOptions, TryLockError},
    net::{IpAddr, Ipv4Addr, Ipv6Addr},
    path::{Path, PathBuf},
    time::Duration,
};

pub(crate) const USAGE: &str = "usage: mainframe-cloud [serve | health | backup [--keep N] [FILE] | check FILE | restore FILE]";

/// Held while the service runs, so a second instance or a restore cannot touch the same database.
pub(crate) fn lock(database: &Path) -> Result<File, Failure> {
    let mut name = database.as_os_str().to_owned();
    name.push(".lock");
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(PathBuf::from(name))
        .map_err(|error| format!("{DATABASE} is in a directory this user cannot write: {error}"))?;
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(TryLockError::WouldBlock) => {
            Err(format!("another mainframe-cloud is using the file in {DATABASE}").into())
        }
        Err(TryLockError::Error(error)) => Err(error.into()),
    }
}

pub(crate) async fn health() -> Result<(), Failure> {
    let mut address = config::listen(&lookup)?;
    if address.ip().is_unspecified() {
        address.set_ip(match address.ip() {
            IpAddr::V4(_) => Ipv4Addr::LOCALHOST.into(),
            IpAddr::V6(_) => Ipv6Addr::LOCALHOST.into(),
        });
    }
    let status = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(4))
        .build()?
        .get(format!("http://{address}{}", request_log::HEALTH))
        .send()
        .await?
        .status();
    if status.is_success() {
        return Ok(());
    }
    Err(format!("the service answered {status}").into())
}

fn stamp() -> String {
    Utc::now().format("%Y%m%dT%H%M%S%3fZ").to_string()
}

pub(crate) fn backup(args: &[&str]) -> Result<(), Failure> {
    let (keep, args) = match args {
        ["--keep", keep, rest @ ..] => (Some(parse_keep(keep)?), rest),
        args => (None, args),
    };
    let database = config::database(&lookup)?;
    let target = match args {
        [] => {
            let directory = database.with_file_name("backups");
            private_directory(&directory)?;
            if keep.is_some() {
                let removed = backup::prune_partials(&directory)?;
                tracing::info!(removed, "abandoned partial backups removed");
            }
            directory.join(format!("cloud-{}.db", stamp()))
        }
        [file] if keep.is_none() => PathBuf::from(file),
        _ => return Err(USAGE.into()),
    };
    backup::create(&database, &target)?;
    let bytes = fs::metadata(&target)?.len();
    tracing::info!(file = %target.display(), bytes, "backup written and checked");
    if let (Some(keep), Some(directory)) = (keep, target.parent()) {
        let removed = backup::prune(directory, keep)?;
        tracing::info!(removed, "old backups removed");
    }
    Ok(())
}

fn parse_keep(value: &str) -> Result<usize, Failure> {
    value
        .parse()
        .ok()
        .filter(|keep| *keep > 0)
        .ok_or_else(|| "--keep needs a number above 0".into())
}

fn private_directory(path: &Path) -> std::io::Result<()> {
    let mut builder = DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(path)
}

pub(crate) fn check(copy: &str) -> Result<(), Failure> {
    backup::verify(Path::new(copy))?;
    tracing::info!("copy is intact");
    Ok(())
}

pub(crate) fn restore(copy: &str) -> Result<(), Failure> {
    let database = config::database(&lookup)?;
    let _instance = lock(&database)?;
    let replaced = backup::restore(Path::new(copy), &database, &stamp())?;
    match replaced {
        Some(old) => tracing::info!(previous = %old.display(), "restored, and kept the old file"),
        None => tracing::info!("restored"),
    }
    Ok(())
}
