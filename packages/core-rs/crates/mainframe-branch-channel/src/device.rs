use crate::{Error, Grant, Side, invitation, removal, trust};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    io::Write,
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

pub struct Device {
    dir: PathBuf,
    keys: Zeroizing<Vec<u8>>,
}

pub(crate) fn noise() -> Result<snow::Builder<'static>, Error> {
    Ok(snow::Builder::new(
        "Noise_KK_25519_ChaChaPoly_SHA256".parse()?,
    ))
}

pub(crate) fn private_dir(dir: &Path) -> Result<(), Error> {
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    Ok(builder.recursive(true).create(dir)?)
}

fn staged(path: &Path, bytes: &[u8]) -> Result<tempfile::NamedTempFile, Error> {
    let dir = path.parent().ok_or(Error::Identity)?;
    private_dir(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    Ok(tmp)
}

fn install(path: &Path, bytes: &[u8]) -> Result<(), Error> {
    match staged(path, bytes)?.persist_noclobber(path) {
        Ok(_) => Ok(()),
        Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(e) => Err(e.error.into()),
    }
}

pub(crate) fn save(path: &Path, value: &impl Serialize) -> Result<(), Error> {
    staged(path, &json(value)?)?
        .persist(path)
        .map_err(|e| e.error)?;
    Ok(())
}

pub(crate) fn remove(path: &Path) -> Result<(), Error> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// The records of `dir`, or none before the first one was saved.
pub(crate) fn records(dir: &Path) -> Result<Vec<PathBuf>, Error> {
    if !dir.try_exists()? {
        return Ok(Vec::new());
    }
    let paths = std::fs::read_dir(dir)?.map(|entry| entry.map(|e| e.path()));
    let mut paths = paths.collect::<Result<Vec<_>, _>>()?;
    paths.retain(|p| p.file_name().is_some_and(|n| n.len() == 43));
    Ok(paths)
}

pub(crate) fn json(value: &impl Serialize) -> Result<Vec<u8>, Error> {
    serde_json::to_vec(value).map_err(|_| Error::Protocol)
}

pub(crate) fn name(value: &impl Serialize) -> Result<String, Error> {
    Ok(B64.encode(Sha256::digest(json(value)?)))
}

fn open(dir: PathBuf) -> Result<Device, Error> {
    private_dir(&dir)?;
    let path = dir.join("identity");
    if !path.try_exists()? {
        let pair = noise()?.generate_keypair()?;
        let mut bytes = Zeroizing::new(pair.private);
        bytes.extend(pair.public);
        install(&path, &bytes)?;
    }
    let keys = Zeroizing::new(std::fs::read(path)?);
    if keys.len() != 64 {
        return Err(Error::Identity);
    }
    Ok(Device { dir, keys })
}

pub(crate) fn decode(key: &str) -> Result<[u8; 32], Error> {
    B64.decode(key)
        .ok()
        .and_then(|b| b.try_into().ok())
        .ok_or(Error::Identity)
}

impl Device {
    pub async fn load(data_dir: &Path) -> Result<Self, Error> {
        let dir = data_dir.join("relay");
        tokio::task::spawn_blocking(move || open(dir))
            .await
            .map_err(|_| Error::Identity)?
    }

    pub fn public_key(&self) -> String {
        B64.encode(&self.keys[32..])
    }

    pub(crate) fn private(&self) -> &[u8] {
        &self.keys[..32]
    }

    pub(crate) fn dir(&self) -> &Path {
        &self.dir
    }

    pub(crate) async fn stored<T: Send + 'static>(
        &self,
        op: impl FnOnce(&Path) -> Result<T, Error> + Send + 'static,
    ) -> Result<T, Error> {
        let dir = self.dir.clone();
        tokio::task::spawn_blocking(move || op(&dir))
            .await
            .map_err(|_| Error::Identity)?
    }

    /// Passes only for a key this device already trusts for that person, or one the invitation proves.
    /// Any other key is recorded for confirmation.
    pub(crate) async fn authorize(&self, grant: &Grant, side: Side) -> Result<(), Error> {
        let (local, remote) = grant.binding.ends(side);
        if local.public_key != self.public_key()
            || remote.user_id.is_empty()
            || remote.membership_id.is_empty()
        {
            return Err(Error::Identity);
        }
        decode(&remote.public_key)?;
        let grant = grant.clone();
        self.stored(move |dir| {
            let (_, remote) = grant.binding.ends(side);
            if trust::contains(dir, remote)? {
                return Ok(());
            }
            if let Some(proof) = &grant.introduction
                && !removal::is_removed(dir, remote)?
                && invitation::redeem(dir, &grant.binding.project_id, remote, proof)?
            {
                return Ok(());
            }
            let refusal = trust::note(dir, &grant, side, false)?;
            Err(Error::Unverified(Box::new(refusal)))
        })
        .await
    }
}
