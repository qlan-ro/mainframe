//! What travels in one stream: the conversation, then the Git continuation.

use super::*;
use mainframe_branch_channel::MAX_TRANSFER;
use mainframe_git::{ContinuationPayload, stream_length, write_continuation};
use mainframe_types::private_fork::{ForkRow, MAX_FORK_BODY_BYTES};
use tokio::io::{AsyncRead, AsyncReadExt as _, AsyncWrite, AsyncWriteExt as _};

const MAGIC: &[u8; 8] = b"MFHAND01";
const MAX_HEADER_BYTES: usize = MAX_FORK_BODY_BYTES + 64 * 1024;

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Remote {
    pub(super) name: String,
    pub(super) url: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Parcel {
    pub(super) title: String,
    pub(super) adapter_id: String,
    pub(super) branch: Option<String>,
    pub(super) remote: Option<Remote>,
    pub(super) rows: Vec<ForkRow>,
    /// Only a task both members can open.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) task_key: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) left_out: Vec<String>,
}

impl Parcel {
    fn encode(&self) -> Result<Vec<u8>, ApiError> {
        let json = serde_json::to_vec(self).map_err(|_| conflict("The session can’t be read."))?;
        let length = u32::try_from(json.len()).map_err(|_| too_large())?;
        Ok([MAGIC.as_slice(), &length.to_be_bytes(), &json].concat())
    }

    /// Refuses what one relay stream cannot carry, before anyone is offered anything.
    pub(super) fn check_size(&self, files: &ContinuationPayload) -> Result<(), ApiError> {
        let length = self.encode()?.len() as u64 + stream_length(files).map_err(git_error)?;
        if length > MAX_TRANSFER {
            return Err(too_large());
        }
        Ok(())
    }

    pub(super) async fn write(
        &self,
        files: &ContinuationPayload,
        out: &mut (impl AsyncWrite + Unpin),
    ) -> Result<(), ApiError> {
        out.write_all(&self.encode()?).await.map_err(io)?;
        write_continuation(files, out).await.map_err(git_error)
    }

    /// Leaves `input` at the first byte of the continuation.
    pub(super) async fn read(input: &mut (impl AsyncRead + Unpin)) -> Result<Self, ApiError> {
        let mut magic = [0; MAGIC.len()];
        input.read_exact(&mut magic).await.map_err(io)?;
        let length = input.read_u32().await.map_err(io)? as usize;
        if magic != *MAGIC || length > MAX_HEADER_BYTES {
            return Err(conflict(
                "The other worker sent something this version can’t read. Update Mainframe on both sides.",
            ));
        }
        let mut json = vec![0; length];
        input.read_exact(&mut json).await.map_err(io)?;
        serde_json::from_slice(&json)
            .map_err(|_| conflict("The session arrived damaged. Try again."))
    }
}

fn too_large() -> ApiError {
    ApiError::Refused {
        code: "move_too_large",
        message: "This session and its changes are over the 50 MB limit. Push the branch first, then hand off again.".into(),
    }
}

pub(super) fn io(error: std::io::Error) -> ApiError {
    git_error(error.into())
}
