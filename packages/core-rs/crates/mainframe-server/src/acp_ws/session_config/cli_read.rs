//! The CLI defaults an inheriting chat's options depend on. Reading them can
//! start the CLI (Codex probes a temporary app server), so one read serves
//! every list built for the same place within a short while.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use mainframe_types::chat::Chat;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::sync::LockExt as _;

use crate::cli_defaults::{self, Place};
use crate::ctx::AppCtx;

const FRESH_FOR: Duration = Duration::from_secs(30);

type Reads = HashMap<String, (Instant, Option<CliDefaults>)>;

static READS: LazyLock<Mutex<Reads>> = LazyLock::new(Mutex::default);

/// How a list gets the CLI defaults it needs.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum CliRead {
    /// Read them, reusing a fresh earlier read.
    Wait,
    /// Use a fresh earlier read only; a setup reply never waits for the CLI.
    Cached,
}

fn key(chat: &Chat) -> String {
    let place = Place::of(chat);
    let (project, directory) = (
        place.project_id.unwrap_or(""),
        place.directory.unwrap_or(""),
    );
    format!("{}\n{project}\n{directory}", chat.adapter_id)
}

/// `None` when `how` is [`CliRead::Cached`] and no fresh read exists.
pub(super) async fn defaults(
    ctx: &AppCtx,
    chat: &Chat,
    how: CliRead,
) -> Option<Option<CliDefaults>> {
    let key = key(chat);
    let fresh = READS
        .lock_recover()
        .get(&key)
        .filter(|(at, _)| at.elapsed() < FRESH_FOR)
        .map(|(_, defaults)| defaults.clone());
    if fresh.is_some() || how == CliRead::Cached {
        return fresh;
    }
    let registry = &ctx.core.adapter_registry;
    let read = cli_defaults::read(&ctx.core.db, registry, &chat.adapter_id, Place::of(chat)).await;
    let mut reads = READS.lock_recover();
    reads.retain(|_, (at, _)| at.elapsed() < FRESH_FOR);
    reads.insert(key, (Instant::now(), read.clone()));
    Some(read)
}
