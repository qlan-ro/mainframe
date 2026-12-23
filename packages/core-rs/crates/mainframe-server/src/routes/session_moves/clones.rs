//! `/api/projects/clones`: cloning a project this worker lacks, as a job a
//! client starts, follows and can cancel. Jobs live in memory; a clone the
//! worker stopped halfway leaves no project behind.

use super::*;
use crate::routes::body::RequestJson;
use crate::routes::projects::real_path;
use crate::routes::projects_named::refuse_moving_running_chats;
use axum::extract::Path;
use mainframe_db::DbError;
use mainframe_git::{CloneOutcome, CloneRequest, RemoteAddress, clone_folder, clone_repository};
use mainframe_types::chat::ProjectKind;
use mainframe_types::session_move::{
    CloneFailure, ClonePhase, CloneProgress, CloneState, GitRemoteFailure, ProjectClone,
};
use mainframe_types::sync::LockExt as _;
use std::sync::Mutex;
use tokio_util::sync::CancellationToken;

const KEPT_JOBS: usize = 32;

struct Job {
    clone: ProjectClone,
    cancel: CancellationToken,
}

#[derive(Default)]
pub(super) struct Clones(Mutex<Vec<Job>>);

impl Clones {
    fn get(&self, id: &str) -> Option<ProjectClone> {
        let jobs = self.0.lock_recover();
        jobs.iter()
            .find(|job| job.clone.id == id)
            .map(|job| job.clone.clone())
    }

    fn set(&self, id: &str, state: CloneState) {
        let mut jobs = self.0.lock_recover();
        if let Some(job) = jobs.iter_mut().find(|job| job.clone.id == id) {
            job.clone.state = state;
        }
    }

    /// Adds the job, or returns the one already running or finished under its id.
    fn add(&self, clone: ProjectClone) -> Result<CancellationToken, ProjectClone> {
        let mut jobs = self.0.lock_recover();
        if let Some(job) = jobs.iter().find(|job| job.clone.id == clone.id) {
            return Err(job.clone.clone());
        }
        let done = |job: &Job| !matches!(job.clone.state, CloneState::Running { .. });
        if jobs.len() >= KEPT_JOBS
            && let Some(oldest) = jobs.iter().position(done)
        {
            jobs.remove(oldest);
        }
        let cancel = CancellationToken::new();
        jobs.push(Job {
            clone,
            cancel: cancel.clone(),
        });
        Ok(cancel)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Start {
    clone_id: String,
    url: String,
    folder: String,
    name: Option<String>,
    /// The named project whose code this is. Without it the clone becomes a project of its own.
    project_id: Option<String>,
}

async fn check_project(ctx: &AppCtx, id: &str) -> Result<(), ApiError> {
    if ctx.require_project(id).await?.kind != ProjectKind::Named {
        return Err(conflict("Only a named project can link folders"));
    }
    Ok(())
}

fn missing() -> ApiError {
    ApiError::NotFound("This clone is no longer known to the worker.".into())
}

pub(super) async fn start(
    State(ctx): State<Arc<AppCtx>>,
    Extension(services): Extension<Arc<Services>>,
    body: RequestJson<Start>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    check_move_id(&body.clone_id)?;
    if let Some(project) = &body.project_id {
        check_project(&ctx, project).await?;
        if let Err(refusal) = refuse_moving_running_chats(&ctx, project).await {
            return Ok(refusal);
        }
    }
    let bad = |error: ContinuationError| invalid(&error.to_string());
    let request = CloneRequest {
        remote: RemoteAddress::parse(&body.url).map_err(bad)?,
        folder: clone_folder(&body.folder, dirs::home_dir().as_deref()).map_err(bad)?,
        id: body.clone_id,
    };
    let clone = ProjectClone {
        id: request.id.clone(),
        url: request.remote.as_str().to_owned(),
        folder: request.folder.to_string_lossy().into_owned(),
        state: CloneState::Running {
            progress: CloneProgress {
                phase: ClonePhase::Connecting,
                percent: None,
            },
        },
    };
    let cancel = match services.clones.add(clone.clone()) {
        Ok(cancel) => cancel,
        Err(known) if known.url == clone.url && known.folder == clone.folder => {
            return Ok(ok(known));
        }
        Err(_) => return Err(conflict("This clone already exists with other details.")),
    };
    tokio::spawn(async move {
        let state = match fetch(&services, &request, cancel).await {
            Ok(()) => register(&ctx, &request, body.name, body.project_id).await,
            Err(ended) => ended,
        };
        services.clones.set(&request.id, state);
    });
    Ok(ok(clone))
}

async fn fetch(
    services: &Services,
    request: &CloneRequest,
    cancel: CancellationToken,
) -> Result<(), CloneState> {
    let report = |progress| {
        services
            .clones
            .set(&request.id, CloneState::Running { progress });
    };
    let outcome = clone_repository(&services.network, request, cancel.cancelled(), report);
    match outcome.await {
        CloneOutcome::Cancelled => Err(CloneState::Cancelled),
        CloneOutcome::Failed(reason) => Err(failed(reason, explain(reason))),
        CloneOutcome::Cloned => Ok(()),
    }
}

/// The clone comes first among the project's folders: new sessions and arriving chats run there.
async fn link(ctx: &AppCtx, project: String, path: String) -> Result<String, DbError> {
    let _guard = ctx.chat.chat_manager.lock_project_folders(&project).await;
    let linked = ctx.core.db.call(move |db| {
        let mut folders = db.projects.folders(&project)?;
        folders.retain(|folder| *folder != path);
        folders.insert(0, path);
        db.projects.set_folders(&project, &folders)?;
        Ok(project)
    });
    linked.await
}

async fn register(
    ctx: &AppCtx,
    request: &CloneRequest,
    name: Option<String>,
    project: Option<String>,
) -> CloneState {
    let path = request.folder.to_string_lossy().into_owned();
    let added = match project {
        Some(project) => link(ctx, project, path).await,
        None => {
            let path = real_path(&path).await;
            let created = ctx.core.db.call(move |db| {
                if let Some(existing) = db.projects.get_by_path(&path)? {
                    return Ok(existing.id);
                }
                Ok(db.projects.create(&path, name.as_deref())?.id)
            });
            created.await
        }
    };
    match added {
        Ok(project_id) => CloneState::Done { project_id },
        Err(error) => {
            tracing::warn!(error = %error, "cloned project not registered");
            failed(
                GitRemoteFailure::Failed,
                "The repository was cloned, but the project couldn’t be added. Open its folder as a project.",
            )
        }
    }
}

fn failed(reason: GitRemoteFailure, message: &str) -> CloneState {
    CloneState::Failed {
        failure: CloneFailure {
            reason,
            message: message.to_owned(),
        },
    }
}

fn explain(reason: GitRemoteFailure) -> &'static str {
    match reason {
        GitRemoteFailure::NoAccess => {
            "This worker can’t open the repository. Sign in to Git on that worker, then try again."
        }
        GitRemoteFailure::Offline => {
            "This worker couldn’t reach the repository. Check its connection, then try again."
        }
        GitRemoteFailure::FolderNotEmpty => {
            "That folder already has files. Choose a new or empty folder."
        }
        GitRemoteFailure::FolderUnavailable => {
            "This worker can’t use that folder. Choose another one."
        }
        GitRemoteFailure::Failed => "Git couldn’t clone this repository.",
    }
}

pub(super) async fn status(
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    Ok(ok(services.clones.get(&id).ok_or_else(missing)?))
}

/// Asks the clone to stop. It reads `cancelled` once its files are gone.
pub(super) async fn cancel(
    Extension(services): Extension<Arc<Services>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let jobs = services.clones.0.lock_recover();
    let job = jobs.iter().find(|job| job.clone.id == id);
    let job = job.ok_or_else(missing)?;
    job.cancel.cancel();
    Ok(ok(&job.clone))
}
