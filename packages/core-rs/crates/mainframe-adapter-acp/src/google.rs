pub(crate) mod history;
mod quota;
use super::*;

pub fn google(path: ResolvedPath) -> AcpAdapter {
    AcpAdapter::new(
        Provider {
            id: "agy",
            name: "Google Antigravity",
            args: &["acp"],
            env: &[],
            catalog: Some(Catalog::Command(&["models"], models)),
            quota: Some(Arc::new(quota::Source)),
            mode: Some(mode),
            capabilities: AdapterCapabilities {
                plan_mode: true,
                auto_mode: true,
                ..Default::default()
            },
            dialect: Dialect::plain(if cfg!(target_os = "macos") {
                "Sign in with agy in Terminal, then send your message again. For Gemini for Mac, run Gemini.app/Contents/Helpers/agy from the Applications folder."
            } else {
                "Sign in with agy in a terminal, then send your message again."
            }),
            supported: |_| Ok(()),
            rules: false,
            plan_handler: None,
        },
        path,
    )
}

fn mode(mode: ExecutionMode, plan: bool) -> Result<(&'static str, Approves)> {
    if plan {
        return Ok(("plan", Approves::Nothing));
    }
    Ok(match mode {
        ExecutionMode::Default => ("default", Approves::Nothing),
        ExecutionMode::AcceptEdits => ("accept-edits", Approves::Nothing),
        ExecutionMode::Auto => ("auto", Approves::Nothing),
        ExecutionMode::Yolo => ("auto", Approves::Everything),
    })
}

fn models(output: &str) -> Vec<AdapterModel> {
    let mut models: Vec<AdapterModel> = vec![];
    for line in output.lines() {
        let Some((id, label)) = line.trim().split_once('\t') else {
            continue;
        };
        let (id, label, effort) = variant(id.trim(), label.trim());
        if id.is_empty() || label.is_empty() {
            continue;
        }
        let first = models.is_empty();
        let model = match models.iter_mut().find(|m| m.id == id) {
            Some(m) => m,
            None => {
                let mut m = mainframe_types::model_choice::unlisted_model(id);
                m.label = label.into();
                m.is_default = Some(first);
                m.default_effort = effort;
                models.push_mut(m)
            }
        };
        if let Some(level) = effort {
            let levels = model.supported_efforts.get_or_insert_default();
            if let Err(i) = levels.binary_search(&level) {
                levels.insert(i, level);
            }
        }
    }
    models
}

fn variant<'a>(
    id: &'a str,
    label: &'a str,
) -> (
    &'a str,
    &'a str,
    Option<mainframe_types::adapter::EffortLevel>,
) {
    if let Some((model, suffix)) = id.rsplit_once('-')
        && let Some((name, level)) = label.strip_suffix(')').and_then(|s| s.rsplit_once(" ("))
        && (level.eq_ignore_ascii_case(suffix) || (suffix == "xhigh" && level == "Extra"))
        && let Ok(effort) = serde_json::from_value(serde_json::Value::String(suffix.into()))
    {
        return (model, name, Some(effort));
    }
    (id, label, None)
}
