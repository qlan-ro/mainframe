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

    pub(crate) fn needs_file(&self) -> bool {
        self.inline_result().is_none() && self.saved_path.is_some()
    }
}

pub(crate) async fn load(img: &mut ImageGenerationItem, thread: &str, home: Option<&Path>) {
    let Some(path) = img.saved_path.clone() else {
        return;
    };
    let Some(home) = home.map(Path::to_owned).or_else(crate::home::owner_home) else {
        return;
    };
    if thread.is_empty() || img.id.is_empty() {
        return;
    }
    let dir = artifact_name(thread);
    let name = format!("{}.png", artifact_name(&img.id));
    let read = tokio::task::spawn_blocking(move || read_png(&home, &dir, &name, Path::new(&path)));
    match read.await {
        Ok(Ok(data)) => img.result = Some(data),
        Ok(Err(err)) => {
            tracing::debug!(chat_id = thread, error = %err, "generated image unavailable")
        }
        Err(err) => tracing::warn!(chat_id = thread, error = %err, "generated image read failed"),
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

fn read_png(home: &Path, thread: &str, name: &str, saved: &Path) -> io::Result<String> {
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
    let limit = crate::history_convert::LOCAL_IMAGE_LIMIT;
    if !meta.is_file() || meta.nlink() != 1 || meta.len() > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit
        || !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        || !bytes.ends_with(b"\0\0\0\0IEND\xae\x42\x60\x82")
    {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(mainframe_types::base64_data::encode(&bytes))
}
