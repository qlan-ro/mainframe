//! One recording, held in memory only. It never reaches the disk, so dropping
//! it (an answer, a failure, or a caller who hung up) is its deletion.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Deserialize;

use super::error::VoiceError;

pub(crate) const MAX_RECORDING_BYTES: usize = 15 * 1024 * 1024;
pub(crate) const MAX_RECORDING_MS: u64 = 10 * 60 * 1000;

/// Accepted media types and the file extension OpenAI reads the format from.
const FORMATS: [(&str, &str); 9] = [
    ("audio/webm", "webm"),
    ("audio/ogg", "ogg"),
    ("audio/mp4", "m4a"),
    ("audio/m4a", "m4a"),
    ("audio/x-m4a", "m4a"),
    ("audio/mpeg", "mp3"),
    ("audio/wav", "wav"),
    ("audio/x-wav", "wav"),
    ("audio/flac", "flac"),
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RecordingInput {
    audio: String,
    media_type: String,
    duration_ms: u64,
}

pub(crate) struct Recording {
    bytes: Vec<u8>,
    media_type: &'static str,
    extension: &'static str,
}

impl Recording {
    /// `duration_ms` is what the device measured; the size limit bounds one that lies.
    pub(crate) fn from_input(input: RecordingInput) -> Result<Self, VoiceError> {
        if input.duration_ms > MAX_RECORDING_MS {
            return Err(VoiceError::RecordingTooLong);
        }
        // A recorder reports parameters too: `audio/webm;codecs=opus`.
        let essence = input.media_type.split(';').next().unwrap_or_default();
        let essence = essence.trim().to_ascii_lowercase();
        let &(media_type, extension) = FORMATS
            .iter()
            .find(|(media_type, _)| *media_type == essence)
            .ok_or(VoiceError::UnsupportedAudio)?;
        if input.audio.len() > MAX_RECORDING_BYTES.div_ceil(3) * 4 {
            return Err(VoiceError::RecordingTooLarge);
        }
        let bytes = STANDARD
            .decode(input.audio)
            .map_err(|_| VoiceError::InvalidRequest)?;
        if bytes.is_empty() || input.duration_ms == 0 {
            return Err(VoiceError::InvalidRequest);
        }
        Ok(Self {
            bytes,
            media_type,
            extension,
        })
    }

    pub(super) fn bytes(&self) -> &[u8] {
        &self.bytes
    }

    pub(super) fn media_type(&self) -> &'static str {
        self.media_type
    }

    pub(super) fn file_name(&self) -> String {
        format!("recording.{}", self.extension)
    }
}
