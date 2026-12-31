//! Tells assistants what their automations found. Every pass looks for the finished runs nobody
//! was told of, so a missed event or a restart loses none.

use std::sync::Arc;
use std::time::Duration;

use mainframe_automations::{AutomationsEngine, FinishedRun};
use mainframe_db::assistant_automations as store;
use mainframe_orchestration::AutomationReport;
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast::{Receiver, error::RecvError};

use crate::ctx::AppCtx;

/// How long a pass that failed waits before the next one.
pub(crate) const RETRY: Duration = Duration::from_secs(10);

pub(crate) fn spawn(ctx: &Arc<AppCtx>, retry: Duration) {
    let Some(engine) = ctx.services.automations.clone() else {
        return;
    };
    let mut events = ctx.core.broadcast.subscribe();
    let ctx = Arc::downgrade(ctx);
    tokio::spawn(async move {
        loop {
            let Some(ctx) = ctx.upgrade() else { return };
            let all_told = report_finished(&ctx, &engine).await;
            drop(ctx);
            let next = run_ended(&mut events);
            let open = if all_told {
                next.await
            } else {
                tokio::time::timeout(retry, next).await.unwrap_or(true)
            };
            if !open {
                return;
            }
        }
    });
}

/// Waits until a run may have ended; false once no more events come.
async fn run_ended(events: &mut Receiver<DaemonEvent>) -> bool {
    loop {
        match events.recv().await {
            Ok(DaemonEvent::AutomationCompleted { .. }) | Err(RecvError::Lagged(_)) => return true,
            Ok(_) => {}
            Err(RecvError::Closed) => return false,
        }
    }
}

/// Whether every finished run is told now.
pub(crate) async fn report_finished(ctx: &AppCtx, engine: &AutomationsEngine) -> bool {
    let runs = match engine.unreported_runs().await {
        Ok(runs) => runs,
        Err(error) => {
            tracing::warn!(%error, "failed to read which runs to report");
            return false;
        }
    };
    let mut all_told = true;
    for run in runs {
        let run_id = run.run_id.clone();
        if let Err(error) = report(ctx, run).await {
            tracing::warn!(run_id, error, "failed to report a run to its assistant");
            all_told = false;
        }
    }
    all_told
}

/// The report goes out before it is recorded here: one that repeats after a crash changes nothing.
async fn report(ctx: &AppCtx, run: FinishedRun) -> Result<(), String> {
    let db = &ctx.core.db;
    let id = run.automation_id.clone();
    let chat = db.call(move |db| store::report_chat(db.connection(), &id));
    let chat = chat.await.map_err(|error| error.to_string())?;
    if let Some(chat_id) = chat.clone() {
        let report = AutomationReport {
            run_id: run.run_id.clone(),
            chat_id,
            name: run.automation_name,
            failed: run.failed,
            text: run.text,
        };
        let told = ctx.chat.orchestration.report_automation(report).await;
        told.map_err(|error| error.message)?;
    }
    let recorded =
        db.call(move |db| store::record_report(db.connection(), &run.run_id, chat.as_deref()));
    recorded.await.map_err(|error| error.to_string())
}
