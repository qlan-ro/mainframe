//! A continuation as one byte stream: a short header with the manifest, then
//! the Git bundle. Both ends work through files in fixed-size pieces, so a
//! large move never sits in memory. Any reliable transport can carry it.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use super::{
    ContinuationError, ContinuationManifest, ContinuationPayload, ContinuationResult,
    MAX_PAYLOAD_BYTES,
};

const MAGIC: &[u8] = b"mainframe-move/1\n";
const MAX_HEADER_BYTES: usize = 64 * 1024;
const CHUNK_BYTES: usize = 64 * 1024;
/// The most bytes a stream may hold: the largest bundle and its header.
pub const MAX_STREAM_BYTES: usize = MAX_PAYLOAD_BYTES + MAX_HEADER_BYTES + MAGIC.len() + 4;

const BUNDLE_NAME: &str = "bundle";
const HEADER_NAME: &str = "header.json";

/// A bundle on disk. One made here is deleted with its last clone; one read
/// from a stream belongs to the folder it was received in.
#[derive(Debug, Clone)]
pub struct BundleFile {
    path: PathBuf,
    bytes: u64,
    sha256: String,
    _temporary: Option<Arc<tempfile::TempPath>>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    manifest: ContinuationManifest,
    bytes: u64,
    sha256: String,
}

fn invalid(reason: &str) -> ContinuationError {
    ContinuationError::InvalidPayload(reason.to_owned())
}

fn malformed(error: &serde_json::Error) -> ContinuationError {
    invalid(&format!("unreadable header: {error}"))
}

impl BundleFile {
    /// Copies `input` to a temporary file, refusing one over [`MAX_PAYLOAD_BYTES`].
    pub async fn temporary(input: impl AsyncRead + Unpin) -> ContinuationResult<Self> {
        let (file, path) = tempfile::Builder::new()
            .prefix("mainframe-move-")
            .tempfile()?
            .into_parts();
        let limit = MAX_PAYLOAD_BYTES as u64;
        let (bytes, sha256) = copy(input, tokio::fs::File::from_std(file), limit).await?;
        Ok(Self {
            path: path.to_path_buf(),
            bytes,
            sha256,
            _temporary: Some(Arc::new(path)),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn bytes(&self) -> u64 {
        self.bytes
    }
}

/// Copies at most `limit` bytes; one more fails with `PayloadTooLarge`.
async fn copy(
    mut input: impl AsyncRead + Unpin,
    mut file: tokio::fs::File,
    limit: u64,
) -> ContinuationResult<(u64, String)> {
    let mut hash = Sha256::new();
    let mut chunk = vec![0; CHUNK_BYTES];
    let mut total = 0u64;
    loop {
        let read = input.read(&mut chunk).await?;
        if read == 0 {
            break;
        }
        total += read as u64;
        if total > limit {
            return Err(ContinuationError::PayloadTooLarge {
                limit: MAX_PAYLOAD_BYTES,
            });
        }
        hash.update(&chunk[..read]);
        file.write_all(&chunk[..read]).await?;
    }
    file.sync_all().await?;
    Ok((total, hex::encode(hash.finalize())))
}

fn encode(payload: &ContinuationPayload) -> ContinuationResult<Vec<u8>> {
    let header = Header {
        manifest: payload.manifest.clone(),
        bytes: payload.bundle.bytes,
        sha256: payload.bundle.sha256.clone(),
    };
    let json = serde_json::to_vec(&header).map_err(|error| malformed(&error))?;
    let length = u32::try_from(json.len()).map_err(|_| invalid("header too long"))?;
    Ok([MAGIC, &length.to_be_bytes(), &json].concat())
}

/// How many bytes [`write_continuation`] sends for `payload`.
pub fn stream_length(payload: &ContinuationPayload) -> ContinuationResult<u64> {
    Ok(encode(payload)?.len() as u64 + payload.bundle.bytes)
}

/// Sends `payload` and flushes. The caller closes the transport.
pub async fn write_continuation(
    payload: &ContinuationPayload,
    out: &mut (impl AsyncWrite + Unpin),
) -> ContinuationResult<()> {
    out.write_all(&encode(payload)?).await?;
    let bundle = tokio::fs::File::open(&payload.bundle.path).await?;
    let sent = tokio::io::copy(&mut bundle.take(payload.bundle.bytes), out).await?;
    if sent != payload.bundle.bytes {
        return Err(invalid("the bundle changed while it was sent"));
    }
    out.flush().await?;
    Ok(())
}

async fn read_header(input: &mut (impl AsyncRead + Unpin)) -> ContinuationResult<Header> {
    let mut magic = [0; MAGIC.len()];
    input.read_exact(&mut magic).await?;
    if magic != *MAGIC {
        return Err(invalid("not a continuation stream"));
    }
    let length = input.read_u32().await? as usize;
    if length > MAX_HEADER_BYTES {
        return Err(invalid("header too long"));
    }
    let mut json = vec![0; length];
    input.read_exact(&mut json).await?;
    let header: Header = serde_json::from_slice(&json).map_err(|error| malformed(&error))?;
    if header.bytes > MAX_PAYLOAD_BYTES as u64 {
        return Err(ContinuationError::PayloadTooLarge {
            limit: MAX_PAYLOAD_BYTES,
        });
    }
    Ok(header)
}

/// Receives one continuation into the existing folder `dir` and stops at its
/// last byte. [`load_continuation`] finds it there once every byte arrived
/// and matched. Checking what it contains is up to `import_continuation`.
pub async fn read_continuation(
    mut input: impl AsyncRead + Unpin,
    dir: &Path,
) -> ContinuationResult<ContinuationPayload> {
    let header = read_header(&mut input).await?;
    let file = tokio::fs::File::create(dir.join(BUNDLE_NAME)).await?;
    let (bytes, sha256) = copy(input.take(header.bytes), file, header.bytes).await?;
    if bytes != header.bytes {
        return Err(invalid("the transfer stopped early"));
    }
    if sha256 != header.sha256 {
        return Err(invalid("the transfer was damaged"));
    }
    let json = serde_json::to_vec(&header).map_err(|error| malformed(&error))?;
    tokio::fs::write(dir.join(HEADER_NAME), json).await?;
    Ok(received(header, dir))
}

/// The continuation an earlier [`read_continuation`] completed in `dir`.
pub async fn load_continuation(dir: &Path) -> ContinuationResult<Option<ContinuationPayload>> {
    let json = match tokio::fs::read(dir.join(HEADER_NAME)).await {
        Ok(json) => json,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    let header: Header = serde_json::from_slice(&json).map_err(|error| malformed(&error))?;
    let length = tokio::fs::metadata(dir.join(BUNDLE_NAME)).await?.len();
    Ok((length == header.bytes).then(|| received(header, dir)))
}

fn received(header: Header, dir: &Path) -> ContinuationPayload {
    ContinuationPayload {
        manifest: header.manifest,
        bundle: BundleFile {
            path: dir.join(BUNDLE_NAME),
            bytes: header.bytes,
            sha256: header.sha256,
            _temporary: None,
        },
    }
}
