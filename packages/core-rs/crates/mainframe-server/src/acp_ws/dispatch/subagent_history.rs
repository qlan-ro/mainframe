use super::*;
use mainframe_types::acp::extensions::{
    SubagentHistoryPageParams, SubagentHistoryParams, SubagentHistorySearchParams,
};
use mainframe_types::display::DisplayMessage;

enum Operation {
    Page(SubagentHistoryPageParams),
    Search(String),
    Export,
}

fn operation(
    request: &JsonRpcRequest,
) -> Result<(SubagentHistoryParams, Operation), JsonRpcResponse> {
    match request.method.as_str() {
        "_mainframe.dev/subagent_history_page" => {
            let params: SubagentHistoryPageParams = parse(request)?;
            let target = SubagentHistoryParams {
                session_id: params.session_id.clone(),
                agent_id: params.agent_id.clone(),
                workflow_run_id: params.workflow_run_id.clone(),
            };
            Ok((target, Operation::Page(params)))
        }
        "_mainframe.dev/subagent_history_search" => {
            let params: SubagentHistorySearchParams = parse(request)?;
            Ok((params.target, Operation::Search(params.query)))
        }
        _ => Ok((parse(request)?, Operation::Export)),
    }
}

pub(super) async fn handle(request: JsonRpcRequest, ctx: &AppCtx, connection: &FacadeConnection) {
    let (target, op) = match operation(&request) {
        Ok(value) => value,
        Err(error) => {
            connection.send_json(&error);
            return;
        }
    };
    let messages = match load(ctx, &target).await {
        Ok(messages) => messages,
        Err(err) => {
            let error = match err {
                mainframe_adapter_api::AdapterError::Invariant(reason)
                    if target.workflow_run_id.is_some() =>
                {
                    rpc::internal_error(reason)
                }
                _ => rpc::invalid_params("Sub-agent transcript is unavailable"),
            };
            connection.send_json(&rpc::error_response(request.id, error));
            return;
        }
    };
    if matches!(op, Operation::Export) {
        let value = export_response(ctx, target, &messages).await;
        connection.send_json(&rpc::success_response(request.id, value));
        return;
    }
    // A sub-agent's own transcript keeps the item form.
    let options = mainframe_acp::history_page::PageOptions {
        turn_rows: false,
        ..super::rows::page_options(connection)
    };
    let result = tokio::task::spawn_blocking(move || render(&messages, op, options)).await;
    match result {
        Ok((value, frames)) => connection.send_result(request.id, value, frames),
        Err(err) => {
            error!(error = %err, chat_id = target.session_id, "sub-agent history worker failed");
            connection.send_json(&rpc::error_response(
                request.id,
                rpc::internal_error("Sub-agent history worker failed"),
            ));
        }
    }
}

/// A sub-agent's transcript, or a workflow agent's when the request names its run.
async fn load(
    ctx: &AppCtx,
    target: &SubagentHistoryParams,
) -> Result<Vec<DisplayMessage>, mainframe_adapter_api::AdapterError> {
    match &target.workflow_run_id {
        Some(run_id) => {
            crate::routes::chat_workflow_runs::workflow_agent_messages(
                ctx,
                &target.session_id,
                run_id,
                &target.agent_id,
            )
            .await
        }
        None => {
            ctx.chat
                .chat_manager
                .get_subagent_history(&target.session_id, target.agent_id.clone())
                .await
        }
    }
}

async fn export_response(
    ctx: &AppCtx,
    target: SubagentHistoryParams,
    messages: &[DisplayMessage],
) -> serde_json::Value {
    let mut ancestors = vec![target.agent_id];
    let markdown = export(messages, &mut ancestors, &|id| {
        ctx.chat
            .chat_manager
            .get_subagent_history(&target.session_id, id)
    })
    .await;
    serde_json::json!({"markdown": markdown})
}

fn render(
    messages: &[DisplayMessage],
    op: Operation,
    options: mainframe_acp::history_page::PageOptions,
) -> (
    serde_json::Value,
    Vec<mainframe_types::acp::extensions::BatchFrame>,
) {
    match op {
        Operation::Page(params) => {
            let mut page = mainframe_acp::history_page::subagent_page(messages, params, options);
            let frames = std::mem::take(&mut page.frames);
            (serde_json::json!(page), frames)
        }
        Operation::Search(query) => (
            serde_json::json!(mainframe_acp::history_search::search(messages, &query)),
            Vec::new(),
        ),
        Operation::Export => unreachable!("export is handled before rendering"),
    }
}

enum Section<'a> {
    Text(&'a str),
    Agent(&'a str),
}

fn sections<'a>(
    blocks: &'a [mainframe_types::display::DisplayContent],
    facts: Option<&'a serde_json::Value>,
    output: &mut Vec<Section<'a>>,
) {
    use mainframe_types::content::LeafContent;
    use mainframe_types::display::{DisplayContent, DisplayNode};
    for block in blocks {
        match block {
            DisplayContent::Leaf(LeafContent::Text { text, .. }) => {
                output.push(Section::Text(text))
            }
            DisplayContent::Node(DisplayNode::ToolCall { id, .. })
                if facts.and_then(|facts| facts.get(id)).is_some() =>
            {
                output.push(Section::Agent(export_agent_id(facts, id)));
            }
            DisplayContent::Node(DisplayNode::TaskGroup { agent_id, .. })
                if facts.and_then(|facts| facts.get(agent_id)).is_some() =>
            {
                output.push(Section::Agent(export_agent_id(facts, agent_id)));
            }
            DisplayContent::Node(
                DisplayNode::ToolGroup { calls } | DisplayNode::TaskGroup { calls, .. },
            ) => {
                sections(calls, facts, output);
            }
            _ => {}
        }
    }
}

fn export_agent_id<'a>(facts: Option<&'a serde_json::Value>, id: &'a str) -> &'a str {
    facts
        .and_then(|facts| facts[id].get("nativeAgentId"))
        .map_or(id, |native| native.as_str().unwrap_or_default())
}

fn export<
    'a,
    E: Send,
    F: std::future::Future<Output = Result<Vec<DisplayMessage>, E>> + Send + 'a,
>(
    messages: &'a [DisplayMessage],
    ancestors: &'a mut Vec<String>,
    load: &'a (impl Fn(String) -> F + Sync),
) -> std::pin::Pin<Box<dyn std::future::Future<Output = String> + Send + 'a>> {
    Box::pin(async move {
        let mut ordered = Vec::new();
        for message in messages {
            let facts = message
                .metadata
                .as_ref()
                .and_then(|meta| meta.get("subagentFacts"));
            sections(&message.content, facts, &mut ordered);
        }
        let mut output = Vec::new();
        for section in ordered {
            match section {
                Section::Text(text) if !text.is_empty() => output.push(text.to_owned()),
                Section::Text(_) => {}
                Section::Agent(id) => {
                    let mut text = String::new();
                    if !id.is_empty()
                        && ancestors.len() < 64
                        && !ancestors.iter().any(|ancestor| ancestor == id)
                        && let Ok(child) = load(id.to_owned()).await
                    {
                        ancestors.push(id.to_owned());
                        text = export(&child, ancestors, load).await;
                        ancestors.pop();
                    }
                    output.push(if text.is_empty() {
                        "Sub-agent transcript unavailable".to_owned()
                    } else {
                        text
                    });
                }
            }
        }
        output.join("\n\n")
    })
}

#[cfg(test)]
#[path = "subagent_history_tests.rs"]
mod tests;
