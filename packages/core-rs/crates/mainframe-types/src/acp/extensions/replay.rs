use serde::{Deserialize, Serialize};

/// The one `encoding` [`ReplayBatchParams`] ships today: `data` is the
/// standard base64 of a zlib-deflated JSON array of `SessionUpdate`s.
pub const REPLAY_BATCH_ENCODING: &str = "deflate+base64";

/// `_mainframe.dev/replay_batch`'s params: one slice of a
/// `session/resume` replay for a connection that opted in with
/// [`super::COMPRESSED_REPLAY_OPT_IN_KEY`]. `count` is the number of `session/update`
/// payloads inside `data`, in replay order; batches for one reply arrive in
/// order and all precede the standard `replay_complete` update. A client that
/// cannot decode `encoding` must treat the replay as failed, never apply a
/// partial batch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayBatchParams {
    pub session_id: String,
    pub encoding: String,
    pub count: usize,
    pub data: String,
}

/// One compressed batch of a history response bound for a binary frame: the
/// zlib-deflated JSON array of `count` `session/update` payloads. Never
/// serialized with the result; the sender frames it (see
/// `mainframe_acp::binary_frame`) and ties it to the response's request id.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BatchFrame {
    pub count: usize,
    pub bytes: Vec<u8>,
}
