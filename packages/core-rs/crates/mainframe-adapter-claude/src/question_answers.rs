use mainframe_adapter_api::AdapterError;
use mainframe_types::adapter::{ControlBehavior, ControlResponse};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

static PENDING: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(Mutex::default);

pub(crate) struct PendingAnswer(String);

impl PendingAnswer {
    pub(crate) fn new(tool_use_id: String, answers: Value) -> Self {
        if let Ok(mut pending) = PENDING.lock() {
            pending.insert(tool_use_id.clone(), answers);
        }
        Self(tool_use_id)
    }
}

impl Drop for PendingAnswer {
    fn drop(&mut self) {
        if let Ok(mut pending) = PENDING.lock() {
            pending.remove(&self.0);
        }
    }
}

pub(crate) fn take(response: &mut ControlResponse) -> Option<Value> {
    let answers = response.question_answers.take()?;
    (response.tool_name.as_deref() == Some("AskUserQuestion")
        && response.behavior == ControlBehavior::Allow
        && answers.is_object())
    .then(|| serde_json::json!({"source": "structuredReply", "answers": answers}))
}

fn answer_path(root: &Path, tool_use_id: &str) -> io::Result<PathBuf> {
    if tool_use_id.is_empty()
        || tool_use_id.len() > 128
        || !tool_use_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "invalid question tool-use ID",
        ));
    }
    Ok(root
        .join("claude-question-answers")
        .join(format!("{tool_use_id}.json")))
}

fn data_root() -> Result<PathBuf, AdapterError> {
    mainframe_runtime::config::get_config()
        .map(|config| config.data_dir.into())
        .map_err(|_| AdapterError::Unavailable("Could not locate the question answer store"))
}

pub(crate) async fn save(tool_use_id: String, answers: Value) -> Result<(), AdapterError> {
    crate::history::run_history_worker(move || {
        let path = answer_path(&data_root()?, &tool_use_id)?;
        write(&path, &answers)
    })
    .await?
}

fn write(path: &Path, answers: &Value) -> Result<(), AdapterError> {
    let dir = path.parent().ok_or(AdapterError::Invariant(
        "question answer path has no parent",
    ))?;
    fs::create_dir_all(dir)?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut file, answers)?;
    file.flush()?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|failure| failure.error)?;
    Ok(())
}

pub(crate) fn load(tool_use_id: &str) -> Option<Value> {
    if let Some(answers) = PENDING
        .lock()
        .ok()
        .and_then(|pending| pending.get(tool_use_id).cloned())
    {
        return Some(answers);
    }
    let answers = data_root().and_then(|root| read(&answer_path(&root, tool_use_id)?));
    match answers {
        Ok(answers) => answers,
        Err(error) => {
            tracing::warn!(%error, "could not read saved question answer");
            None
        }
    }
}

fn read(path: &Path) -> Result<Option<Value>, AdapterError> {
    match fs::File::open(path) {
        Ok(file) => Ok(Some(serde_json::from_reader(io::BufReader::new(file))?)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn recovers_an_other_answer_verbatim_from_disk() {
        let root = tempfile::Builder::new()
            .prefix("mf-548-")
            .tempdir()
            .unwrap();
        let path = answer_path(root.path(), "toolu_synthetic").unwrap();
        assert_eq!(read(&path).unwrap(), None);
        let answers = json!({"Color?": {"options": [], "other": "Blue, with a matte finish"}});
        write(
            &path,
            &json!({"source": "structuredReply", "answers": answers}),
        )
        .unwrap();
        let result = crate::history_tool_result::question_result(
            r#"The user answered: "Color?"="Blue, with a matte finish"."#.into(),
            Some(&json!({"answers": {"Color?": "Blue, with a matte finish"}})),
            false,
            || read(&path).unwrap(),
        );
        assert_eq!(
            serde_json::from_str::<Value>(&result).unwrap(),
            json!({
                "answers": {"Color?": {
                    "options": [],
                    "other": "Blue, with a matte finish",
                    "legacy": "Blue, with a matte finish"
                }},
                "originalReply": r#"The user answered: "Color?"="Blue, with a matte finish"."#
            })
        );
    }
}
