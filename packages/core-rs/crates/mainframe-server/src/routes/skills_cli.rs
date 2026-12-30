//! `/api/projects/{id}/skills-cli/…` — installs and uninstalls skills via the
//! `skills` CLI. The service layer
//! (`skills_cli::{manifest,probe,install,uninstall}`) does the validation and
//! CLI work; this module only resolves the project, parses the request shape,
//! and maps `SkillsCliError` onto the wire contract.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::parse_body;
use crate::routes::git_scope::resolve_work_scope;
use crate::skills_cli::{
    self, ManifestOutcome, ProbeOutcome, ProcessRunner, Scope, SkillsCliError,
};

fn fail_with_tail(error: &str, tail: &str, exit_code: Option<i32>) -> Response {
    (
        StatusCode::BAD_GATEWAY,
        axum::Json(json!({
            "success": false,
            "error": error,
            "tail": tail,
            "exitCode": exit_code,
        })),
    )
        .into_response()
}

/// Installed or removed skills reach the slash lists of active sessions.
fn changed(ctx: &Arc<AppCtx>) -> Response {
    crate::acp_ws::session_commands::skills_changed(ctx, None);
    ok_empty()
}

fn map_error(operation: &str, project_id: &str, err: SkillsCliError) -> Response {
    match err {
        SkillsCliError::Rejected(reason) => fail(StatusCode::BAD_REQUEST, reason.to_string()),
        SkillsCliError::Busy => fail(
            StatusCode::CONFLICT,
            "A skills operation is already running for this scope",
        ),
        SkillsCliError::ManifestDecode(err) => {
            tracing::warn!(project_id, operation, error = %err, "skills manifest decode failed");
            fail_with_tail(&err.to_string(), "", Some(0))
        }
        SkillsCliError::Cli {
            reason,
            tail,
            exit_code,
        } => {
            tracing::warn!(
                project_id,
                operation,
                exit_code,
                "skills CLI operation failed"
            );
            fail_with_tail(&reason, &tail, exit_code)
        }
    }
}

// Returns `None` rather than `Result<_, Response>` — clippy's `result_large_err`
// flags a `Response`-sized `Err`, and the two call sites already build the
// rejection response themselves.
fn parse_scope(raw: Option<&str>) -> Option<Scope> {
    match raw {
        Some("project") => Some(Scope::Project),
        Some("global") => Some(Scope::Global),
        _ => None,
    }
}

fn manifest_json(outcome: ManifestOutcome) -> serde_json::Value {
    match outcome {
        ManifestOutcome::Available { entries } => {
            let entries: Vec<serde_json::Value> = entries
                .iter()
                .map(|e| {
                    json!({
                        "name": e.name,
                        "scope": match e.scope { Scope::Project => "project", Scope::Global => "global" },
                        "source": e.source,
                        "sourceType": e.source_type,
                        "skillPath": e.skill_path,
                    })
                })
                .collect();
            json!({ "status": "available", "entries": entries })
        }
        ManifestOutcome::Unavailable {
            executable,
            package_runner,
        } => {
            json!({ "status": "unavailable", "executable": executable, "packageRunner": package_runner })
        }
    }
}

fn probe_json(outcome: ProbeOutcome) -> serde_json::Value {
    match outcome {
        ProbeOutcome::Probed { skills } => {
            let skills: Vec<serde_json::Value> = skills
                .into_iter()
                .map(|s| json!({ "name": s.name, "description": s.description }))
                .collect();
            json!({ "status": "probed", "skills": skills })
        }
        ProbeOutcome::Unparseable => json!({ "status": "unparseable" }),
    }
}

// The wire contract documents an optional `?adapterId=` on this route for
// symmetry with the other three, but `skills_cli::manifest` lists every
// installed skill regardless of which adapter is asking — axum ignores
// unrecognized query params, so there's nothing to parse here.
async fn manifest(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let base = match resolve_work_scope(&ctx, &id, None, None).await {
        Ok(scope) => scope.path,
        Err(resp) => return resp.into_response(),
    };
    let runner = ProcessRunner::new(ctx.core.resolved_path.clone());
    match skills_cli::manifest(&runner, &ctx.core.resolved_path, &id, &base).await {
        Ok(outcome) => ok(manifest_json(outcome)),
        Err(err) => map_error("manifest", &id, err),
    }
}

#[derive(Deserialize)]
struct ProbeBody {
    source: Option<String>,
}

async fn probe(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    let base = match resolve_work_scope(&ctx, &id, None, None).await {
        Ok(scope) => scope.path,
        Err(resp) => return resp.into_response(),
    };
    let Some(parsed) = parse_body::<ProbeBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    let Some(source) = parsed.source.filter(|s| !s.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "source is required");
    };
    let runner = ProcessRunner::new(ctx.core.resolved_path.clone());
    match skills_cli::probe(&runner, &ctx.core.resolved_path, &id, &base, &source).await {
        Ok(outcome) => ok(probe_json(outcome)),
        Err(err) => map_error("probe", &id, err),
    }
}

#[derive(Deserialize)]
struct InstallBody {
    source: Option<String>,
    skills: Option<Vec<String>>,
    scope: Option<String>,
    #[serde(rename = "adapterId")]
    adapter_id: Option<String>,
}

async fn install(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    let base = match resolve_work_scope(&ctx, &id, None, None).await {
        Ok(scope) => scope.path,
        Err(resp) => return resp.into_response(),
    };
    let Some(parsed) = parse_body::<InstallBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    let Some(source) = parsed.source.filter(|s| !s.is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "source is required");
    };
    let Some(scope) = parse_scope(parsed.scope.as_deref()) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "scope must be \"project\" or \"global\"",
        );
    };
    let skills = parsed.skills.unwrap_or_default();
    let runner = ProcessRunner::new(ctx.core.resolved_path.clone());
    let result = skills_cli::install(
        &runner,
        &ctx.core.resolved_path,
        crate::skills_cli::InstallRequest {
            project_id: &id,
            project_path: &base,
            source: &source,
            skills: &skills,
            scope,
            adapter_id: parsed.adapter_id.as_deref(),
        },
    )
    .await;
    match result {
        Ok(()) => changed(&ctx),
        Err(err) => map_error("install", &id, err),
    }
}

#[derive(Deserialize)]
struct UninstallBody {
    skills: Option<Vec<String>>,
    scope: Option<String>,
    #[serde(rename = "adapterId")]
    adapter_id: Option<String>,
}

async fn uninstall(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let base = match resolve_work_scope(&ctx, &id, None, None).await {
        Ok(scope) => scope.path,
        Err(resp) => return resp.into_response(),
    };
    let Some(parsed) = parse_body::<UninstallBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    let Some(scope) = parse_scope(parsed.scope.as_deref()) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "scope must be \"project\" or \"global\"",
        );
    };
    let skills = parsed.skills.unwrap_or_default();
    let runner = ProcessRunner::new(ctx.core.resolved_path.clone());
    let result = skills_cli::uninstall(
        &runner,
        &ctx.core.resolved_path,
        &id,
        &base,
        &skills,
        scope,
        parsed.adapter_id.as_deref(),
    )
    .await;
    match result {
        Ok(()) => changed(&ctx),
        Err(err) => map_error("uninstall", &id, err),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/{id}/skills-cli/manifest", get(manifest))
        .route("/api/projects/{id}/skills-cli/probe", post(probe))
        .route("/api/projects/{id}/skills-cli/install", post(install))
        .route("/api/projects/{id}/skills-cli/uninstall", post(uninstall))
}

#[cfg(test)]
#[path = "skills_cli_tests.rs"]
mod tests;
