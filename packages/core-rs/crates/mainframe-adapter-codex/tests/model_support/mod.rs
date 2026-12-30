use mainframe_adapter_api::test_support::NullSink;
use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_adapter_codex::CodexSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use mainframe_types::adapter::{ForkSource, SessionOptions, SessionSpawnOptions};
use serde_json::Value;
use std::{fs, sync::Arc};

#[derive(Clone, Copy, PartialEq)]
pub enum Start {
    New,
    Resume,
    /// Opened through `spawn_on_open`, which resumes a saved thread eagerly.
    Open {
        saved: bool,
    },
    Fork,
}

pub struct Fixture {
    dir: tempfile::TempDir,
}
impl Fixture {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let capture = serde_json::to_string(&dir.path().join("capture.jsonl").to_str()).unwrap();
        let script = format!(
            r#"#!/usr/bin/python3
import json,sys,os
model = 'cli-configured'
for line in sys.stdin:
    with open({capture},'a') as capture: capture.write(line)
    req = json.loads(line)
    if 'id' not in req: continue
    method,params = req['method'],req.get('params',{{}})
    if method == 'initialize' and os.path.exists('handshake-error'):
        with open('probe.pid','w') as pid: pid.write(str(os.getpid()))
        print(json.dumps({{'id':req['id'],'error':{{'message':'handshake rejected'}}}}),flush=True)
        continue
    result = {{}}
    if method == 'config/read': result = {{'config':{{}} if os.path.exists('no-config') else {{'model':'cli-configured','model_reasoning_effort':'persistent' if os.path.exists('unknown-effort') else 'high'}}}}
    if method in ('thread/start','thread/resume','thread/fork'):
        model = params.get('model') or ('old-session-model' if method != 'thread/start' else ('cli-native' if os.path.exists('no-config') else 'cli-configured'))
        result = {{'thread':{{'id':'thread-1','forkedFromId':'parent-thread' if method == 'thread/fork' else None}},'model':model}}
    if method in ('thread/start','thread/resume') and os.path.exists('missing-model'): result.pop('model', None)
    if method == 'thread/read': result = {{'thread':{{'id':'thread-1','model':model}}}}
    if method == 'skills/list': result = json.load(open('skills.json')) if os.path.exists('skills.json') else {{'data':[]}}
    if method == 'turn/start':
        model = params.get('model') or params['collaborationMode']['settings']['model']
        result = {{'turn':{{'id':'turn-1','status':'inProgress'}}}}
    print(json.dumps({{'id':req['id'],'result':result}}),flush=True)
"#
        );
        let exe = dir.path().join("codex");
        mainframe_runtime::test_support::write_python_script(&exe, &script).unwrap();
        Self { dir }
    }
    pub fn project(&self) -> String {
        self.dir.path().to_string_lossy().into_owned()
    }
    pub fn executable(&self) -> String {
        self.dir.path().join("codex").to_string_lossy().into_owned()
    }
    /// Turns on one of the script's failure modes.
    pub fn flag(&self, name: &str) {
        fs::write(self.dir.path().join(name), "").unwrap();
    }
    /// What the script answers `skills/list` with.
    pub fn skills(&self, reply: &Value) {
        fs::write(self.dir.path().join("skills.json"), reply.to_string()).unwrap();
    }
    pub fn requests(&self) -> Vec<Value> {
        fs::read_to_string(self.dir.path().join("capture.jsonl"))
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }
    pub async fn session(&self, model: &str, resume: bool) -> CodexSession {
        let start = if resume { Start::Resume } else { Start::New };
        self.start(model, start, None).await.unwrap()
    }
    pub async fn fork_session(&self, model: &str) -> CodexSession {
        self.start(model, Start::Fork, None).await.unwrap()
    }
    pub async fn session_with_hint(&self, model: &str, hint: &str) -> CodexSession {
        self.start(model, Start::New, Some(hint)).await.unwrap()
    }
    pub async fn start(
        &self,
        model: &str,
        start: Start,
        hint: Option<&str>,
    ) -> Result<CodexSession, AdapterError> {
        let resume = matches!(start, Start::Resume | Start::Open { saved: true });
        let session = CodexSession::new(
            SessionOptions {
                codex_home: None,
                project_path: self.project(),
                chat_id: resume.then(|| "thread-1".into()),
                mainframe_chat_id: "chat-1".into(),
                session_file_path: None,
                fork_source: (start == Start::Fork).then(|| ForkSource {
                    source_session_id: "parent-thread".into(),
                    resume_path: None,
                    last_turn_id: None,
                }),
            },
            None,
            ResolvedPath::from_value("/usr/bin:/bin"),
            Arc::new(BackgroundTaskTracker::new()),
        );
        session.set_transcript_present_override(resume);
        let options = SessionSpawnOptions {
            model: Some(model.into()),
            executable_path: Some(self.executable()),
            permission_mode: None,
            plan_mode: None,
            system_prompt: None,
            tuning: None,
            small_fast_model: None,
            default_model: hint.map(str::to_owned),
            no_persistence: None,
            orchestration_mcp: None,
            read_only: false,
        };
        if let Start::Open { .. } = start {
            session.spawn_on_open(options, Arc::new(NullSink)).await?;
        } else {
            session.spawn(Some(options), None).await?;
        }
        Ok(session)
    }
}
