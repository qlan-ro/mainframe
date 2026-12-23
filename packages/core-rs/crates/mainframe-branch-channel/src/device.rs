use crate::{Error, Peer};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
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

fn install(path: &Path, bytes: &[u8]) -> Result<(), Error> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or(Error::Identity)?)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    match tmp.persist_noclobber(path) {
        Ok(_) => Ok(()),
        Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(e) => Err(e.error.into()),
    }
}

fn open(dir: PathBuf) -> Result<Device, Error> {
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.recursive(true).create(&dir)?;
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

    pub fn fingerprint(key: &str) -> Result<String, Error> {
        Ok(B64.encode(Sha256::digest(decode(key)?)))
    }

    pub async fn invite(&self, peer: &Peer, expected: &str) -> Result<(), Error> {
        if Self::fingerprint(&peer.public_key)? != expected {
            return Err(Error::KeyChanged);
        }
        self.check(peer, true).await
    }

    pub(crate) async fn check(&self, peer: &Peer, remember: bool) -> Result<(), Error> {
        if peer.user_id.is_empty() || peer.membership_id.is_empty() {
            return Err(Error::Identity);
        }
        let fingerprint = Self::fingerprint(&peer.public_key)?;
        let paths = [("user", &peer.user_id), ("member", &peer.membership_id)].map(|(kind, id)| {
            self.dir.join(format!(
                "{kind}-{}",
                B64.encode(Sha256::digest(id.as_bytes()))
            ))
        });
        tokio::task::spawn_blocking(move || {
            for path in &paths {
                if path.try_exists()? && std::fs::read(path)? != fingerprint.as_bytes() {
                    return Err(Error::KeyChanged);
                }
            }
            if remember {
                for path in &paths {
                    install(path, fingerprint.as_bytes())?;
                    if std::fs::read(path)? != fingerprint.as_bytes() {
                        return Err(Error::KeyChanged);
                    }
                }
            }
            Ok(())
        })
        .await
        .map_err(|_| Error::Identity)?
    }
}
