use super::error::WorkerError;
use super::providers::Provider;
use super::remote::AfterReboot;
use super::service_fakes::VERSION;
use super::service_harness::Harness;
use super::site::Workspace;

const ID: &str = "0123456789abcdef0123456789abcdef";

fn workspace() -> Workspace {
    Workspace {
        project_id: "studio".into(),
        worker_id: "cloud-worker".into(),
        workspace_id: "my-workspace".into(),
        cloud_url: "https://cloud.example.com".into(),
    }
}

async fn installed(h: &Harness) {
    let checked = h
        .service
        .check_server("dev@box", Some("Build"), Some(ID))
        .await
        .unwrap();
    assert_eq!((checked.worker_id.as_str(), checked.installed), (ID, false));
    h.service.install(ID).await.unwrap();
}

fn remote(h: &Harness, call: usize) -> String {
    let world = h.ports.world();
    let args = &world.ssh_calls[call];
    let dash = args.iter().position(|a| a == "--").unwrap();
    args[dash + 2..].join(" ")
}

#[tokio::test]
async fn a_project_worker_installs_in_its_own_folder_and_starts_without_a_forward() {
    let h = Harness::new();
    installed(&h).await;
    let started = h
        .service
        .start_workspace(ID, Some(workspace()))
        .await
        .unwrap();

    assert_eq!(
        h.remote_ops(),
        ["prepare", "prepare", "upload", "install", "workspace"]
    );
    assert!(remote(&h, 2).starts_with(&format!("cat > .mainframe-project-workers/{ID}/incoming/")));
    let start = remote(&h, 4);
    assert!(
        start.starts_with(&format!("/bin/sh -s -- project {ID} workspace {VERSION} ")),
        "{start}"
    );
    assert!(
        start.ends_with(&format!(
            " {} studio cloud-worker my-workspace https://cloud.example.com",
            started.gateway_port
        )),
        "{start}"
    );
    assert_eq!(started.after_reboot, AfterReboot::NeedsLinger);
    assert!(h.ports.world().masters.is_empty());
    let listed = h.service.list().unwrap();
    assert_eq!(listed[0].cloud_worker_id.as_deref(), Some("cloud-worker"));
    assert!(listed[0].base_url.is_none());
}

#[tokio::test]
async fn a_restarted_server_gets_its_workspace_back_from_what_was_saved() {
    let h = Harness::new();
    installed(&h).await;
    assert_eq!(
        h.service.start_workspace(ID, None).await,
        Err(WorkerError::InvalidWorkspace)
    );
    let first = h
        .service
        .start_workspace(ID, Some(workspace()))
        .await
        .unwrap();
    {
        let mut world = h.ports.world();
        world.running_port = None;
        world.gateway_port = None;
    }
    assert_eq!(h.service.start_workspace(ID, None).await, Ok(first));
}

#[tokio::test]
async fn stopping_a_worker_ends_it_on_the_server_and_it_can_start_again() {
    let h = Harness::new();
    installed(&h).await;
    let first = h.service.start_workspace(ID, Some(workspace())).await;
    h.service.stop(ID).await.unwrap();
    assert_eq!(remote(&h, 5), format!("/bin/sh -s -- project {ID} stop"));
    assert_eq!(h.ports.world().running_port, None);
    assert_eq!(h.service.start_workspace(ID, None).await, first);

    let personal = h.setup("dev@box", None).await.unwrap().connection;
    assert_eq!(personal.after_reboot, AfterReboot::Automatic);
    h.service.stop(&personal.worker_id).await.unwrap();
    let listed = h.service.list().unwrap();
    assert!(listed.iter().all(|worker| worker.base_url.is_none()));
}

#[tokio::test]
async fn a_taken_gateway_port_moves_to_a_new_one() {
    let h = Harness::new();
    installed(&h).await;
    let first = h
        .service
        .start_workspace(ID, Some(workspace()))
        .await
        .unwrap();
    {
        let mut world = h.ports.world();
        world.gateway_port = None;
        world.busy_remote_ports.insert(first.gateway_port);
    }
    let second = h.service.start_workspace(ID, None).await.unwrap();
    assert_ne!(second.gateway_port, first.gateway_port);
}

#[tokio::test]
async fn a_release_without_the_gateway_says_so() {
    let h = Harness::new();
    installed(&h).await;
    h.ports.world().ships_gateway = false;
    assert_eq!(
        h.service.start_workspace(ID, Some(workspace())).await,
        Err(WorkerError::NoGateway)
    );
}

#[tokio::test]
async fn personal_and_project_workers_at_one_login_stay_apart() {
    let h = Harness::new();
    installed(&h).await;
    let personal = h.setup("dev@box", None).await.unwrap().connection.worker_id;

    assert_ne!(personal, ID);
    assert_eq!(h.service.list().unwrap().len(), 2);
    assert_eq!(
        h.service.start(ID, None).await.unwrap_err(),
        WorkerError::UnknownWorker
    );
    assert_eq!(
        h.service.reconnect(ID, None).await.unwrap_err(),
        WorkerError::UnknownWorker
    );
    assert_eq!(
        h.service
            .start_workspace(&personal, Some(workspace()))
            .await,
        Err(WorkerError::UnknownWorker)
    );
    let sign_in = |id: &str| {
        h.service
            .sign_in_args(id, Provider::Claude)
            .unwrap()
            .pop()
            .unwrap()
    };
    assert!(sign_in(ID).contains(&format!(
        "HOME=\"$HOME/.mainframe-project-workers/{ID}/home\""
    )));
    assert!(!sign_in(&personal).contains("project-workers"));
}

#[tokio::test]
async fn a_failed_install_continues_without_checking_the_server_again() {
    let h = Harness::new();
    let checked = h.service.check_server("box", None, None).await.unwrap();
    let good = std::mem::replace(&mut h.ports.world().served_archive, b"cut off".to_vec());
    assert!(h.service.install(&checked.worker_id).await.is_err());
    h.ports.world().served_archive = good;
    h.service.install(&checked.worker_id).await.unwrap();
    assert!(
        h.service
            .check_server("box", None, None)
            .await
            .unwrap()
            .installed
    );
    assert_eq!(h.service.list().unwrap().len(), 1);
}
