//! Tells assistants what their automations found. Every pass looks for the finished runs nobody
//! was told of, so a missed event or a restart loses none.

use std::sync::Arc;

use mainframe_automations::{AutomationsEngine, FinishedRun};
use mainframe_db::{DbError, assistant_automations as store};
use mainframe_orchestration::AutomationReport;
use mainframe_types::automation::AutomationQuietRun;
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast::error::RecvError;

use crate::ctx::AppCtx;

pub(crate) fn spawn(ctx: &Arc<AppCtx>) {
    let Some(engine) = ctx.services.automations.clone() else {
        return;
    };
    let mut events = ctx.core.broadcast.subscribe();
    let ctx = Arc::downgrade(ctx);
    tokio::spawn(async move {
        loop {
            let Some(ctx) = ctx.upgrade() else { return };
            report_finished(&ctx, &engine).await;
            drop(ctx);
            loop {
                match events.recv().await {
                    Ok(DaemonEvent::AutomationCompleted { .. }) | Err(RecvError::Lagged(_)) => {
                        break;
                    }
                    Ok(_) => {}
                    Err(RecvError::Closed) => return,
                }
            }
        }
    });
}

pub(crate) async fn report_finished(ctx: &AppCtx, engine: &AutomationsEngine) {
    let runs = match engine.unreported_runs().await {
        Ok(runs) => runs,
        Err(error) => {
            tracing::warn!(%error, "failed to read which runs to report");
            return;
        }
    };
    for run in runs {
        let run_id = run.run_id.clone();
        if let Err(error) = report(ctx, run).await {
            tracing::warn!(run_id, error, "failed to report a run to its assistant");
        }
    }
}

/// The report goes out before it is recorded here: one that repeats after a crash changes nothing.
async fn report(ctx: &AppCtx, run: FinishedRun) -> Result<(), String> {
    let db = &ctx.core.db;
    let id = run.automation_id.clone();
    let chat = db.call(move |db| store::report_chat(db.connection(), &id));
    let chat = chat.await.map_err(|error| error.to_string())?;
    let quiet = run.nothing_new && !run.failed;
    if let Some(chat_id) = chat.clone().filter(|_| !quiet) {
        let report = AutomationReport {
            run_id: run.run_id.clone(),
            chat_id,
            name: run.automation_name.clone(),
            failed: run.failed,
            text: run.text,
        };
        let told = ctx.chat.orchestration.report_automation(report).await;
        told.map_err(|error| error.message)?;
    }
    let (row, target) = (
        AutomationQuietRun {
            run_id: run.run_id,
            automation_id: run.automation_id,
            name: run.automation_name,
            at: run.finished_at,
        },
        chat.clone(),
    );
    let recorded = db.call(move |db| -> Result<(), DbError> {
        store::record_report(db.connection(), &row, target.as_deref(), quiet)
    });
    recorded.await.map_err(|error| error.to_string())?;
    if let Some(chat) = chat.filter(|_| quiet) {
        ctx.chat.chat_manager.emit_chat_updated(&chat);
    }
    Ok(())
}
