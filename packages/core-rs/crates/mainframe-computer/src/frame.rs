//! Frames: a 4-byte big-endian length, then that many bytes of UTF-8 JSON.

use serde::Serialize;
use serde::de::DeserializeOwned;
use tokio::io::{AsyncRead, AsyncReadExt as _, AsyncWrite, AsyncWriteExt as _};

/// Room for the largest image and element list. The helper's own limit for
/// frames from the daemon is [`MAX_REQUEST_FRAME`].
pub const MAX_FRAME: usize = 4 * 1024 * 1024;
pub const MAX_REQUEST_FRAME: usize = 256 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum FrameError {
    #[error("the socket failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("a frame of {0} bytes is over the limit")]
    TooLarge(usize),
    /// Without serde's text, which quotes what it could not read.
    #[error("a frame is not a message of this protocol")]
    Malformed,
}

/// Not cancel safe: a dropped read loses the bytes it already took.
pub async fn read_frame<T: DeserializeOwned>(
    reader: &mut (impl AsyncRead + Unpin),
    max: usize,
) -> Result<T, FrameError> {
    let len = usize::try_from(reader.read_u32().await?).unwrap_or(usize::MAX);
    if len > max {
        return Err(FrameError::TooLarge(len));
    }
    let mut body = vec![0; len];
    reader.read_exact(&mut body).await?;
    serde_json::from_slice(&body).map_err(|_| FrameError::Malformed)
}

pub async fn write_frame<T: Serialize + Sync>(
    writer: &mut (impl AsyncWrite + Unpin),
    message: &T,
    max: usize,
) -> Result<(), FrameError> {
    let body = serde_json::to_vec(message).map_err(|_| FrameError::Malformed)?;
    let len = u32::try_from(body.len()).map_err(|_| FrameError::TooLarge(body.len()))?;
    if body.len() > max {
        return Err(FrameError::TooLarge(body.len()));
    }
    writer.write_u32(len).await?;
    writer.write_all(&body).await?;
    writer.flush().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    #[tokio::test]
    async fn a_frame_round_trips_and_a_bad_one_names_its_fault() {
        let mut wire = Vec::new();
        write_frame(&mut wire, &json!({"a": 1}), 64).await.unwrap();
        assert_eq!(wire[..4], [0, 0, 0, 7]);
        let read: Value = read_frame(&mut wire.as_slice(), 64).await.unwrap();
        assert_eq!(read, json!({"a": 1}));

        let long = write_frame(&mut Vec::new(), &"x".repeat(64), 64).await;
        assert!(matches!(long, Err(FrameError::TooLarge(66))));

        // The length alone refuses it: nothing is allocated or read.
        let huge = u32::MAX.to_be_bytes();
        let read = read_frame::<Value>(&mut huge.as_slice(), 64).await;
        assert!(matches!(read, Err(FrameError::TooLarge(_))));

        let mut garbage = 6u32.to_be_bytes().to_vec();
        garbage.extend(b"secret");
        let error = read_frame::<Value>(&mut garbage.as_slice(), 64).await;
        let error = error.unwrap_err();
        assert!(matches!(error, FrameError::Malformed));
        assert!(!error.to_string().contains("secret"));

        let cut = read_frame::<Value>(&mut wire[..8].as_ref(), 64).await;
        assert!(matches!(cut, Err(FrameError::Io(_))));
    }
}
