//! Starts Computer Use on a person's own Mac.

use std::path::Path;
use std::sync::Arc;

use mainframe_computer::peer::RefuseUnverified;
use mainframe_computer::{ComputerConfig, ComputerUse, OnChange, Timing};
use mainframe_orchestration::OrchestrationService;
use mainframe_types::computer::ComputerUpdate;
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast;

use crate::db::Db;

pub(crate) fn attach(
    orchestration: &OrchestrationService,
    db: &Db,
    data_dir: &Path,
    version: &str,
    events: &broadcast::Sender<DaemonEvent>,
) {
    let personal = crate::worker_role::personal_worker_from_env();
    let computer = ComputerUse::new(ComputerConfig {
        socket: data_dir.join("computer/helper.sock"),
        daemon_version: version.to_owned(),
        supported: cfg!(target_os = "macos") && personal,
        settings: Arc::new(db.clone()),
        peer: Arc::new(RefuseUnverified),
        timing: Timing::default(),
        on_change: announce(events.clone()),
    });
    // Runs until the daemon exits, which closes the helper's connection.
    drop(computer.start());
    orchestration.attach_computer(computer);
}

pub(crate) fn announce(events: broadcast::Sender<DaemonEvent>) -> OnChange {
    Box::new(move |chat_id| {
        let chat_id = chat_id.map(str::to_owned);
        let event = DaemonEvent::ComputerUpdated(ComputerUpdate { chat_id });
        if events.send(event).is_err() {
            tracing::trace!("no client hears about Computer Use");
        }
    })
}
