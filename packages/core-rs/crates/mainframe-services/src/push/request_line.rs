use super::truncate_with_ellipsis;
use mainframe_types::adapter::ControlRequest;

const LINE_MAX_CHARS: usize = 200;

/// What the request asks on one short line, for lists of the owner's own clients: the first
/// question, the command or the file. `None` for a plan and for tools whose input isn't for a glance.
pub fn request_line(request: &ControlRequest) -> Option<String> {
    let line = asked(request)?
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    (!line.is_empty()).then(|| truncate_with_ellipsis(&line, LINE_MAX_CHARS))
}

fn asked(request: &ControlRequest) -> Option<String> {
    let input = &request.input;
    match request.tool_name.as_str() {
        "AskUserQuestion" => {
            let first = input.get("questions")?.pointer("/0/question")?;
            first.as_str().map(str::to_owned)
        }
        "ExitPlanMode" => None,
        "Bash" | "command_execution" => input.get("command")?.as_str().map(str::to_owned),
        tool => {
            let path = input.get("file_path")?.as_str()?;
            Some(format!("{tool} {path}"))
        }
    }
}
