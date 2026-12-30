//! Runs the real binary, because start-up, logging and shutdown only exist there.
mod backup;
mod start;
mod stop;

use mainframe_cloud::{CloudStore, SessionGrant, VerifiedMember};
use reqwest::{Client, RequestBuilder, StatusCode};
use serde_json::{Value, json};
use std::{
    net::TcpListener,
    process::{Command, Output, Stdio},
    time::Duration,
};
use tempfile::TempDir;
use tokio::{io::AsyncReadExt, process::Child, task::JoinHandle};

struct Service {
    dir: TempDir,
    port: u16,
}

struct Running {
    child: Child,
    log: JoinHandle<String>,
    base: String,
    http: Client,
}

impl Service {
    fn new() -> Self {
        let free = TcpListener::bind("127.0.0.1:0").unwrap();
        Self {
            dir: tempfile::tempdir().unwrap(),
            port: free.local_addr().unwrap().port(),
        }
    }

    fn database(&self) -> std::path::PathBuf {
        self.dir.path().join("cloud.db")
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_mainframe-cloud"));
        command
            .args(args)
            .env_clear()
            .env("MAINFRAME_CLOUD_DATABASE", self.database())
            .env("MAINFRAME_CLOUD_PORT", self.port.to_string())
            .env(
                "MAINFRAME_CLOUD_PUBLIC_URL",
                format!("http://127.0.0.1:{}", self.port),
            )
            .env("MAINFRAME_CLOUD_ORIGINS", "tauri://localhost")
            .env("MAINFRAME_CLOUD_GITHUB_CLIENT_ID", "Iv1.test")
            .stdout(Stdio::piped());
        command
    }

    fn output(&self, args: &[&str]) -> (bool, String) {
        read(self.command(args).output().unwrap())
    }

    /// GitHub is out of reach in tests, so sessions come from the store before the service starts.
    async fn session(&self, name: &str) -> String {
        let store = CloudStore::open(&self.database()).unwrap();
        let member = VerifiedMember {
            subject: format!("github:{name}"),
            name: name.into(),
            session_id: None,
        };
        let grant: SessionGrant = store.sign_in(member).await.unwrap();
        let grant = serde_json::to_value(grant).unwrap();
        grant["accessToken"].as_str().unwrap().into()
    }

    async fn start(&self) -> Running {
        let mut child = tokio::process::Command::from(self.command(&[]))
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let mut stdout = child.stdout.take().unwrap();
        let log = tokio::spawn(async move {
            let mut log = String::new();
            stdout.read_to_string(&mut log).await.unwrap();
            log
        });
        let running = Running {
            child,
            log,
            base: format!("http://127.0.0.1:{}", self.port),
            http: Client::new(),
        };
        let ready = async {
            while running.get("/healthz").send().await.is_err() {
                tokio::task::yield_now().await;
            }
        };
        tokio::time::timeout(Duration::from_secs(20), ready)
            .await
            .unwrap();
        running
    }
}

fn read(output: Output) -> (bool, String) {
    (
        output.status.success(),
        String::from_utf8(output.stdout).unwrap(),
    )
}

impl Running {
    fn get(&self, path: &str) -> RequestBuilder {
        self.http.get(format!("{}{path}", self.base))
    }

    async fn post(&self, token: Option<&str>, path: &str, body: Value) -> Value {
        let mut request = self.http.post(format!("{}{path}", self.base)).json(&body);
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        let response = request.send().await.unwrap();
        assert_eq!(response.status(), StatusCode::OK, "{path}");
        response.json::<Value>().await.unwrap()["data"].take()
    }

    fn terminate(&self) {
        let id = i32::try_from(self.child.id().unwrap()).unwrap();
        let process = rustix::process::Pid::from_raw(id).unwrap();
        rustix::process::kill_process(process, rustix::process::Signal::TERM).unwrap();
    }

    async fn finish(mut self) -> (bool, String) {
        tokio::time::timeout(Duration::from_secs(20), async {
            let status = self.child.wait().await.unwrap();
            (status.success(), self.log.await.unwrap())
        })
        .await
        .unwrap()
    }
}

fn key(letter: &str) -> Value {
    json!({"publicKey":letter.repeat(42) + "A"})
}
