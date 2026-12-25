use super::*;

#[derive(Debug, Deserialize)]
struct BranchArgBody {
    branch: String,
}

pub(super) async fn preview_merge(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    let data: BranchArgBody = match body_of(val) {
        Ok(d) => d,
        Err(m) => return fail_with(&m),
    };
    if data.branch.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "branch must not be empty");
    }
    git_result(
        ctx.core
            .git
            .for_project(path)
            .preview_merge(&data.branch)
            .await,
        "preview merge",
    )
}

pub(super) async fn merge(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    let data: BranchArgBody = match body_of(val) {
        Ok(d) => d,
        Err(m) => return fail_with(&m),
    };
    if data.branch.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "branch must not be empty");
    }
    git_result(
        ctx.core.git.for_project(path).merge(&data.branch).await,
        "merge",
    )
}

pub(super) async fn rebase(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    let data: BranchArgBody = match body_of(val) {
        Ok(d) => d,
        Err(m) => return fail_with(&m),
    };
    if data.branch.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "branch must not be empty");
    }
    git_result(
        ctx.core.git.for_project(path).rebase(&data.branch).await,
        "rebase",
    )
}

pub(super) async fn abort(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, _val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    git_result(ctx.core.git.for_project(path).abort().await, "abort")
}

pub(super) async fn update_all(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(q): Query<ChatIdQuery>,
    body: Bytes,
) -> Response {
    let (path, _val) = match resolve(&ctx, &id, &q, &body).await {
        Ok(v) => v,
        Err(r) => return r.into_response(),
    };
    git_result(
        ctx.core.git.for_project(path).update_all().await,
        "updateAll",
    )
}
