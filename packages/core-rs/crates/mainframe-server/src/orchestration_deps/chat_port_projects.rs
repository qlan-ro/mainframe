//! The projects a chat may start work in.

use mainframe_orchestration::errors::PortError;
use mainframe_orchestration::ports::ProjectView;
use mainframe_types::chat::NO_PROJECT_ID;

use crate::db::Db;

pub(super) async fn exists(db: &Db, project_id: &str) -> bool {
    if project_id == NO_PROJECT_ID {
        return true;
    }
    let id = project_id.to_string();
    match db.call(move |d| d.projects.get(&id)).await {
        Ok(project) => project.is_some(),
        Err(err) => {
            tracing::warn!(project_id, error = %err, "failed to read project");
            false
        }
    }
}

pub(super) async fn list(db: &Db) -> Result<Vec<ProjectView>, PortError> {
    let projects = db
        .call(|d| d.projects.list())
        .await
        .map_err(|err| PortError::Internal(format!("projects: {err}")))?;
    let view = |project: mainframe_types::chat::Project| ProjectView {
        id: project.id,
        name: project.name,
    };
    Ok(projects.into_iter().map(view).collect())
}
