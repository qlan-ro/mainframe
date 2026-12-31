use std::path::{Path, PathBuf};

use base64::{Engine as _, engine::general_purpose::STANDARD};

use super::paths::{Target, open_canonical};
use crate::bounded_read::{MIB, read_open};
use crate::picture_type;

pub(super) struct Assets<'a> {
    target: &'a Target,
    attempts: usize,
    remaining: u64,
}

impl<'a> Assets<'a> {
    pub fn new(target: &'a Target) -> Self {
        Self {
            target,
            attempts: 128,
            remaining: 16 * MIB,
        }
    }

    fn resolve(&mut self, from: &Path, reference: &str) -> Option<(PathBuf, PathBuf)> {
        self.attempts = self.attempts.checked_sub(1)?;
        if reference.len() > 4096 || self.remaining == 0 {
            return None;
        }
        self.target.asset(from, reference)
    }

    fn read(&mut self, path: &Path, limit: u64) -> Option<Vec<u8>> {
        let file = open_canonical(path).ok()?;
        let bytes = read_open(file, self.remaining.min(limit)).ok()?;
        self.remaining -= bytes.len() as u64;
        Some(bytes)
    }

    pub fn script(&mut self, from: &Path, reference: &str) -> Option<String> {
        let (path, resolved) = self.resolve(from, reference)?;
        let ext = extension(&path)?;
        if !matches!(ext.as_str(), "js" | "mjs") || extension(&resolved)? != ext {
            return None;
        }
        String::from_utf8(self.read(&resolved, 5 * MIB)?).ok()
    }

    pub fn sheet(&mut self, from: &Path, reference: &str) -> Option<(PathBuf, String)> {
        let (path, resolved) = self.resolve(from, reference)?;
        if extension(&path)? != "css" || extension(&resolved)? != "css" {
            return None;
        }
        let bytes = self.read(&resolved, MIB)?;
        Some((path, String::from_utf8(bytes).ok()?))
    }

    pub fn image(&mut self, from: &Path, reference: &str, budget: usize) -> Option<String> {
        let (path, resolved) = self.resolve(from, reference)?;
        let mime = image_type(&path)?;
        if image_type(&resolved)? != mime {
            return None;
        }
        let bytes = self.read(&resolved, 5 * MIB)?;
        if picture_type::of(&bytes) != Some(mime) {
            return None;
        }
        let mut data = format!("data:image/{mime};base64,");
        let length = bytes.len().div_ceil(3) * 4;
        if data.len() + length > budget {
            return None;
        }
        data.reserve_exact(length);
        STANDARD.encode_string(bytes, &mut data);
        Some(data)
    }
}

fn extension(path: &Path) -> Option<String> {
    Some(path.extension()?.to_str()?.to_ascii_lowercase())
}

fn image_type(path: &Path) -> Option<&'static str> {
    match extension(path)?.as_str() {
        "png" => Some("png"),
        "jpg" | "jpeg" => Some("jpeg"),
        "gif" => Some("gif"),
        "webp" => Some("webp"),
        _ => None,
    }
}
