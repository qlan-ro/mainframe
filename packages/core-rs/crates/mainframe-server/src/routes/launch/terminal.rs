use super::*;
use axum::Json;

#[derive(Deserialize)]
pub(super) struct TerminalScope {
    folder: String,
}

#[derive(Deserialize)]
pub(super) struct Input {
    run: String,
    #[serde(default)]
    data: String,
    size: Option<(u16, u16)>,
}

pub(super) async fn attach(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, name)): Path<(String, String)>,
    Query(scope): Query<TerminalScope>,
) -> Response {
    let registry = &ctx.infra.launch_registry;
    if let Some(manager) = registry.get(&project_id, &scope.folder)
        && let Some(run) = manager.terminal_run(&name).await
    {
        return ok(run);
    }
    fail(StatusCode::CONFLICT, "The launch has stopped.")
}

pub(super) async fn write(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, name)): Path<(String, String)>,
    Query(scope): Query<TerminalScope>,
    Json(input): Json<Input>,
) -> Response {
    if input.data.len() > 65536
        || input
            .size
            .is_some_and(|(cols, rows)| !(1..=4096).contains(&cols) || !(1..=4096).contains(&rows))
    {
        return fail(StatusCode::BAD_REQUEST, "Invalid terminal input.");
    }
    let registry = &ctx.infra.launch_registry;
    let Some(manager) = registry.get(&project_id, &scope.folder) else {
        return fail(StatusCode::CONFLICT, "The launch has stopped.");
    };
    match manager
        .terminal_input(&name, &input.run, &input.data, input.size)
        .await
    {
        Ok(()) => ok_empty(),
        Err(error) if error.kind() == std::io::ErrorKind::NotConnected => {
            fail(StatusCode::CONFLICT, "This run has ended.")
        }
        Err(_) => fail(
            StatusCode::SERVICE_UNAVAILABLE,
            "The launch did not accept input.",
        ),
    }
}
