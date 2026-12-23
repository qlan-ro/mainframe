//! Starts Computer Use on a person's own Mac.

use std::path::Path;
use std::sync::Arc;

use mainframe_chat::chat_manager::ChatManager;
use mainframe_computer::peer::helper_check;
use mainframe_computer::{Change, ComputerConfig, ComputerUse, OnChange, Timing};
use mainframe_orchestration::OrchestrationService;
use mainframe_types::computer::ComputerUpdate;
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast;

use crate::db::Db;
use crate::orchestration_deps::push::{MAX_ANCESTORS, task_parent};

pub(crate) fn attach(
    orchestration: &Arc<OrchestrationService>,
    db: &Db,
    data_dir: &Path,
    version: &str,
    on_change: OnChange,
) {
    let personal = crate::worker_role::personal_worker_from_env();
    let computer = ComputerUse::new(ComputerConfig {
        socket: data_dir.join("computer/helper.sock"),
        daemon_version: version.to_owned(),
        supported: cfg!(target_os = "macos") && personal,
        settings: Arc::new(db.clone()),
        peer: helper_check(),
        timing: Timing::default(),
        on_change,
    });
    // Runs until the daemon exits, which closes the helper's connection.
    drop(computer.start());
    orchestration.attach_computer(computer);
}

pub(crate) fn announce(
    events: broadcast::Sender<DaemonEvent>,
    chats: &Arc<ChatManager>,
) -> OnChange {
    let chats = Arc::downgrade(chats);
    Box::new(move |change| {
        let chat_id = match change {
            Change::All => None,
            Change::Chat(chat_id) => Some(chat_id),
            Change::Waiting(chat_id) => {
                if let Some(chats) = chats.upgrade() {
                    announce_waiting(&chats, chat_id.clone());
                }
                Some(chat_id)
            }
        };
        let event = DaemonEvent::ComputerUpdated(ComputerUpdate { chat_id });
        if events.send(event).is_err() {
            tracing::trace!("no client hears about Computer Use");
        }
    })
}

/// A task chat has no row of its own, so what it waits for shows on the chats
/// above it.
fn announce_waiting(chats: &ChatManager, chat_id: String) {
    let mut next = Some(chat_id);
    for _ in 0..MAX_ANCESTORS {
        let Some(chat_id) = next else { return };
        chats.emit_chat_updated(&chat_id);
        next = chats.get_chat(&chat_id).as_ref().and_then(task_parent);
    }
}
