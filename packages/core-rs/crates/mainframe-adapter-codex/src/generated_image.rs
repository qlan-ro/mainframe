use std::fs::File;
use std::io::{self, Read};
use std::os::unix::fs::MetadataExt;
use std::path::Path;

use rustix::fs::{Mode, OFlags, open, openat};

use crate::item_types::ImageGenerationItem;

impl ImageGenerationItem {
    pub(crate) fn inline_result(&self) -> Option<&str> {
        self.result.as_deref().filter(|s| !s.trim().is_empty())
    }

    pub(crate) fn saved_in(&self, thread: &str) -> bool {
        !thread.is_empty()
            && self
                .saved_path
                .as_deref()
                .and_then(|path| Path::new(path).parent())
                .is_some_and(|dir| dir.ends_with(artifact_name(thread)))
    }

    pub(crate) fn needs_file(&self) -> bool {
        self.inline_result().is_none() && self.saved_path.is_some()
    }
}

#[derive(Clone, Copy)]
pub(crate) struct ImageBudget {
    bytes: u64,
    pixels: u64,
}

impl Default for ImageBudget {
    fn default() -> Self {
        Self {
            bytes: 64 * 1024 * 1024,
            pixels: 64 * 1024 * 1024,
        }
    }
}

pub(crate) async fn load(
    img: &mut ImageGenerationItem,
    thread: &str,
    home: Option<&Path>,
    budget: &mut ImageBudget,
) {
    if budget.bytes == 0 || budget.pixels == 0 || thread.is_empty() || img.id.is_empty() {
        return;
    }
    let Some(path) = img.saved_path.clone() else {
        return;
    };
    let Some(home) = home.map(Path::to_owned).or_else(crate::home::owner_home) else {
        return;
    };
    let dir = artifact_name(thread);
    let name = format!("{}.png", artifact_name(&img.id));
    let mut remaining = *budget;
    let read = tokio::task::spawn_blocking(move || {
        let data = read_png(&home, &dir, &name, Path::new(&path), &mut remaining);
        (data, remaining)
    });
    let result = read
        .await
        .map_err(io::Error::other)
        .and_then(|(data, remaining)| {
            *budget = remaining;
            data
        });
    match result {
        Ok(data) => img.result = Some(data),
        Err(err) => tracing::debug!(chat_id = thread, error = %err, "generated image unavailable"),
    }
}

// Codex sanitizes both ids in image_generation_artifact_path.
fn artifact_name(id: &str) -> String {
    id.chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_') {
                ch
            } else {
                '_'
            }
        })
        .collect()
}

fn read_png(
    home: &Path,
    thread: &str,
    name: &str,
    saved: &Path,
    budget: &mut ImageBudget,
) -> io::Result<String> {
    let relative = Path::new("generated_images").join(thread).join(name);
    if !saved.is_absolute()
        || (saved != home.join(&relative) && saved != home.canonicalize()?.join(&relative))
    {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    // Open each component relative to its parent so a renamed symlink cannot redirect a read.
    let directory = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::DIRECTORY;
    let home = open(home, directory, Mode::empty())?;
    let directory = directory | OFlags::NOFOLLOW;
    let root = openat(home, "generated_images", directory, Mode::empty())?;
    let folder = openat(root, thread, directory, Mode::empty())?;
    let flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK;
    let file = File::from(openat(folder, name, flags, Mode::empty())?);
    let meta = file.metadata()?;
    let limit = crate::history_convert::LOCAL_IMAGE_LIMIT.min(budget.bytes);
    if !meta.is_file() || meta.nlink() != 1 || meta.len() > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    budget.bytes = budget.bytes.saturating_sub(bytes.len() as u64);
    if bytes.len() as u64 > limit || !bytes.ends_with(b"\0\0\0\0IEND\xae\x42\x60\x82") {
        return Err(io::ErrorKind::InvalidData.into());
    }
    validate_png(&bytes, budget)?;
    Ok(mainframe_types::base64_data::encode(&bytes))
}

fn validate_png(bytes: &[u8], budget: &mut ImageBudget) -> io::Result<()> {
    let mut decoder = png::Decoder::new(io::Cursor::new(bytes));
    decoder.set_limits(png::Limits {
        bytes: 8 * 1024 * 1024,
    });
    decoder.ignore_checksums(false);
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    let header = decoder.read_header_info()?;
    let pixels = u64::from(header.width) * u64::from(header.height);
    if header.width.max(header.height) > 8192 || pixels > budget.pixels {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut reader = decoder.read_info()?;
    if reader.info().animation_control.is_some() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    budget.pixels -= pixels;
    while reader.next_row()?.is_some() {}
    reader.finish()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grayscale_row(width: u32) -> Vec<u8> {
        let mut bytes = Vec::new();
        let encoder = png::Encoder::new(&mut bytes, width, 1);
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(&vec![0; width as usize]).unwrap();
        writer.finish().unwrap();
        bytes
    }

    #[test]
    fn png_decode_limits_each_side_and_the_total_pixels_in_a_read() {
        let mut budget = ImageBudget {
            pixels: 8193,
            ..Default::default()
        };
        assert!(validate_png(&grayscale_row(8193), &mut budget).is_err());
        validate_png(&grayscale_row(8192), &mut budget).unwrap();
        assert!(validate_png(&grayscale_row(2), &mut budget).is_err());
        validate_png(&grayscale_row(1), &mut budget).unwrap();
    }
}
