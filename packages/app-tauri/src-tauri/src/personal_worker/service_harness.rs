//! The real worker service over the in-memory server.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use super::error::WorkerError;
use super::service::{Service, Started};
use super::service_fakes::{FakePorts, VERSION};
use super::session::ExitHook;
use super::store::{random_hex, Store};

pub struct Harness {
    pub ports: FakePorts,
    pub service: Service<FakePorts>,
    pub dropped: Arc<Mutex<Vec<String>>>,
    dir: PathBuf,
}

impl Harness {
    pub fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("mfw-svc-{}", random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        let ports = FakePorts::default();
        let dropped = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&dropped);
        let on_exit: ExitHook = Arc::new(move |id: &str| sink.lock().unwrap().push(id.to_string()));
        let store = Store::new(dir.join("personal-workers.json"));
        let service = Service::new(ports.clone(), store, VERSION.into(), dir.clone(), on_exit);
        Self {
            ports,
            service,
            dropped,
            dir,
        }
    }

    /// Every setup step of a personal worker in turn, as the wizard runs them.
    pub async fn setup(&self, target: &str, label: Option<&str>) -> Result<Started, WorkerError> {
        let checked = self.service.check_server(target, label, None).await?;
        self.service.install(&checked.worker_id).await?;
        self.service.start(&checked.worker_id, None).await
    }

    /// Remote operations in call order, e.g. `prepare`, `upload`, `start`.
    pub fn remote_ops(&self) -> Vec<String> {
        self.ports
            .world()
            .ssh_calls
            .iter()
            .map(|args| {
                let dash = args.iter().position(|a| a == "--").unwrap();
                match args.get(dash + 2).map(String::as_str) {
                    Some("/bin/sh") if args[dash + 5] == "project" => args[dash + 7].clone(),
                    Some("/bin/sh") => args[dash + 5].clone(),
                    Some("cat") => "upload".into(),
                    _ => args[args.iter().position(|a| a == "-O").unwrap() + 1].clone(),
                }
            })
            .collect()
    }
}

impl Drop for Harness {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}
