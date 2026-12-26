use std::{
    collections::VecDeque,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

use mainframe_types::sync::LockExt as _;
use serde::{Deserialize, Serialize, de::DeserializeOwned};

use crate::history_validation::HistoryValidation;

const ENTRY_LIMIT: u64 = 32 * 1024 * 1024;
const TOTAL_LIMIT: u64 = 512 * 1024 * 1024;
const COUNT_LIMIT: usize = 32768;

/// Raise it when what an entry keeps changes. An app update alone keeps the entries.
const FORMAT: u32 = 1;

#[derive(Serialize, Deserialize)]
pub(super) struct Entry<T> {
    #[serde(default)]
    format: u32,
    pub(super) validation: HistoryValidation,
    pub(super) index: T,
}

impl<T> Entry<T> {
    pub(super) fn new(validation: HistoryValidation, index: T) -> Self {
        Self {
            format: FORMAT,
            validation,
            index,
        }
    }
}

#[derive(Default)]
struct Budget {
    order: VecDeque<(PathBuf, u64)>,
    bytes: u64,
}

impl Budget {
    /// Entries of a session that is gone are removed.
    fn scan(dir: &Path, known: impl Fn(&str) -> bool) -> io::Result<Self> {
        let mut files = Vec::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            if !entry.file_type()?.is_file() {
                continue;
            }
            let path = entry.path();
            if path.extension().is_some_and(|ext| ext == "idx") {
                let id = path.file_stem().and_then(|stem| stem.to_str());
                if !id.is_some_and(&known) {
                    remove(&path)?;
                    continue;
                }
                let stat = entry.metadata()?;
                files.push((stat.modified()?, path, stat.len()));
            }
        }
        files.sort_unstable();
        let mut budget = Self::default();
        for (_, path, size) in files {
            budget.record(path, size);
        }
        Ok(budget)
    }

    fn record(&mut self, path: PathBuf, size: u64) {
        self.order.push_back((path, size));
        self.bytes += size;
    }

    fn forget(&mut self, path: &Path) {
        if let Some(i) = self.order.iter().position(|(file, _)| file == path)
            && let Some((_, size)) = self.order.remove(i)
        {
            self.bytes -= size;
        }
    }

    fn reserve(&mut self, size: u64) -> io::Result<()> {
        while self.bytes + size > TOTAL_LIMIT || self.order.len() >= COUNT_LIMIT {
            let Some((file, bytes)) = self.order.front() else {
                break;
            };
            remove(file)?;
            self.bytes -= bytes;
            self.order.pop_front();
        }
        Ok(())
    }
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

pub(super) struct SearchFiles {
    dir: PathBuf,
    budget: Mutex<Option<Budget>>,
}

impl SearchFiles {
    pub(super) fn new(cache: String) -> Self {
        Self {
            dir: PathBuf::from(cache).join("search"),
            budget: Mutex::default(),
        }
    }

    fn path(&self, id: &str) -> Option<PathBuf> {
        (!id.is_empty()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')))
        .then(|| self.dir.join(format!("{id}.idx")))
    }

    pub(super) fn read<T: DeserializeOwned>(&self, id: &str) -> Option<Entry<T>> {
        let path = self.path(id)?;
        if !fs::symlink_metadata(&self.dir).ok()?.is_dir() {
            return None;
        }
        let stat = fs::symlink_metadata(&path).ok()?;
        if !stat.is_file() || stat.len() > ENTRY_LIMIT {
            return None;
        }
        let mut bytes = Vec::new();
        File::open(path)
            .ok()?
            .take(ENTRY_LIMIT + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        let mut entry: Entry<T> = serde_json::from_slice(&bytes).ok()?;
        entry.validation.fingerprint.ignore_app_version();
        (entry.format == FORMAT).then_some(entry)
    }

    pub(super) fn delete(&self, id: &str) {
        let Some(path) = self.path(id) else { return };
        let mut guard = self.budget.lock_recover();
        if !fs::symlink_metadata(&self.dir).is_ok_and(|s| s.is_dir()) {
            return;
        }
        if let Err(error) = remove(&path) {
            tracing::warn!(chat_id=id,%error,"could not delete search index");
        } else if let Some(budget) = guard.as_mut() {
            budget.forget(&path);
        }
    }

    pub(super) fn write<T: Serialize>(
        &self,
        id: &str,
        entry: Entry<T>,
        known: impl Fn(&str) -> bool,
    ) -> io::Result<()> {
        let Some(path) = self.path(id) else {
            return Ok(());
        };
        let bytes = serde_json::to_vec(&entry)?;
        let size = bytes.len() as u64;
        if size > ENTRY_LIMIT {
            return Ok(());
        }
        let mut guard = self.budget.lock_recover();
        if guard.is_none() {
            private_dir(&self.dir)?;
            *guard = Some(Budget::scan(&self.dir, known)?);
        }
        let Some(budget) = guard.as_mut() else {
            return Ok(());
        };
        if !fs::symlink_metadata(&self.dir)?.is_dir() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        if path.try_exists()? {
            remove(&path)?;
            budget.forget(&path);
        }
        budget.reserve(size)?;
        let mut options = File::options();
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.write(true).create_new(true).open(&path)?;
        budget.record(path, size);
        file.write_all(&bytes)
    }
}

fn private_dir(dir: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.recursive(true).create(dir)?;
    if !fs::symlink_metadata(dir)?.is_dir() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    #[cfg(unix)]
    fs::set_permissions(dir, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    Ok(())
}
