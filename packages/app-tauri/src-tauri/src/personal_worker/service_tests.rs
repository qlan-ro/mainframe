use super::error::WorkerError;
use super::release::sha256_hex;
use super::service_fakes::{metadata_with, ARCHIVE, DAEMON_PID, PAIRING_CODE, VERSION};
use super::service_harness::Harness;

async fn settle() {
    for _ in 0..10 {
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn setup_installs_the_verified_release_and_returns_pairing_details() {
    let h = Harness::new();
    let setup = h.setup("dev@box.example", None).await.unwrap();

    assert_eq!(setup.connection.label, "box.example");
    let forward = h.ports.world().forwards[0];
    assert_eq!(
        setup.connection.base_url,
        format!("http://127.0.0.1:{forward}")
    );
    let json = serde_json::to_value(&setup).unwrap();
    assert_eq!(json["pairingCode"], PAIRING_CODE);
    assert_eq!(json["workerId"], setup.connection.worker_id.as_str());
    assert!(!format!("{setup:?}").contains(PAIRING_CODE));

    assert_eq!(
        h.remote_ops(),
        ["prepare", "prepare", "upload", "install", "start", "check", "forward", "pair"]
    );
    let pair = h.ports.world().ssh_calls.last().unwrap().clone();
    assert_eq!(pair.last().unwrap(), &DAEMON_PID.to_string());
    assert!(!pair.iter().any(|arg| arg.contains(PAIRING_CODE)));
    assert_eq!(h.ports.world().uploads, vec![ARCHIVE.to_vec()]);
    let install = h.ports.world().ssh_calls[3].clone();
    assert!(install.contains(&sha256_hex(ARCHIVE)));

    let listed = h.service.list().unwrap();
    assert_eq!(listed[0].version.as_deref(), Some(VERSION));
    assert_eq!(
        listed[0].base_url.as_deref(),
        Some(setup.connection.base_url.as_str())
    );
}

#[tokio::test]
async fn retrying_setup_reuses_the_install_worker_and_ports() {
    let h = Harness::new();
    let first = h.setup("box", Some("Lab")).await.unwrap();
    h.ports.world().ssh_calls.clear();
    let second = h.setup("box", Some("Lab box")).await.unwrap();

    assert_eq!(
        h.remote_ops(),
        ["prepare", "prepare", "start", "check", "forward", "pair"]
    );
    assert_eq!(second.connection.worker_id, first.connection.worker_id);
    assert_eq!(second.connection.base_url, first.connection.base_url);
    assert_eq!(second.connection.label, "Lab box");
    assert_eq!(h.ports.world().uploads.len(), 1);
    assert_eq!(h.service.list().unwrap().len(), 1);
}

#[tokio::test]
async fn an_unverifiable_or_tampered_download_installs_and_starts_nothing() {
    for (case, expected) in [
        ("tampered", WorkerError::DigestMismatch),
        ("no digest", WorkerError::ReleaseUnverifiable),
    ] {
        let h = Harness::new();
        match case {
            "tampered" => h.ports.world().served_archive = b"official linux x64 tarbalL".to_vec(),
            _ => h.ports.world().metadata = metadata_with(None),
        }
        assert_eq!(h.setup("box", None).await.unwrap_err(), expected, "{case}");
        assert_eq!(h.remote_ops(), ["prepare", "prepare"], "{case}");
        assert!(h.ports.world().masters.is_empty(), "{case}");
    }
}

#[tokio::test]
async fn ssh_refusals_stop_before_anything_is_installed() {
    let h = Harness::new();
    h.ports.world().ssh_stderr = Some("Host key verification failed.".into());
    assert_eq!(
        h.setup("box", None).await.unwrap_err(),
        WorkerError::HostKeyNotTrusted
    );
    assert_eq!(h.remote_ops(), ["prepare"]);
    assert!(h.service.list().unwrap().is_empty());

    assert_eq!(
        h.setup("-oProxyCommand=x", None).await.unwrap_err(),
        WorkerError::InvalidTarget
    );
    assert_eq!(h.remote_ops(), ["prepare"]);
}

#[tokio::test]
async fn a_different_or_non_strict_process_behind_the_forward_is_never_connected() {
    let not_ours = WorkerError::ListenerNotVerified;
    for (case, pid, version, strict, expected) in [
        ("other process", DAEMON_PID + 1, VERSION, true, &not_ours),
        ("other release", DAEMON_PID, "2.3.0", true, &not_ours),
        (
            "older worker",
            DAEMON_PID,
            VERSION,
            false,
            &WorkerError::InsecureWorker,
        ),
    ] {
        let h = Harness::new();
        {
            let mut world = h.ports.world();
            world.health_pid = pid;
            world.health_version = version.into();
            world.strict_auth = strict;
        }
        assert_eq!(&h.setup("box", None).await.unwrap_err(), expected, "{case}");
        assert_eq!(h.service.list().unwrap()[0].base_url, None, "{case}");
        assert!(!h.remote_ops().contains(&"pair".to_string()), "{case}");
        assert!(
            *h.ports.world().masters[0].borrow(),
            "{case}: master must close"
        );
    }
}

#[tokio::test]
async fn a_newer_release_another_computer_installed_is_kept_and_listed() {
    let h = Harness::new();
    h.setup("box", None).await.unwrap();
    {
        let mut world = h.ports.world();
        world.running_release = "2.5.0".into();
        world.health_version = "2.5.0".into();
    }
    h.setup("box", None).await.unwrap();
    let listed = h.service.list().unwrap();
    assert_eq!(listed[0].version.as_deref(), Some("2.5.0"));
}

#[tokio::test]
async fn reconnect_refuses_a_worker_that_no_longer_requires_authentication() {
    let h = Harness::new();
    let id = h.setup("box", None).await.unwrap().connection.worker_id;
    h.service.disconnect(&id).await.unwrap();
    h.ports.world().strict_auth = false;

    assert_eq!(
        h.service.reconnect(&id, None).await.unwrap_err(),
        WorkerError::InsecureWorker
    );
    assert_eq!(h.service.list().unwrap()[0].base_url, None);
    assert!(*h.ports.world().masters[1].borrow());
}

#[tokio::test]
async fn busy_ports_move_to_fresh_ones_and_are_remembered() {
    let h = Harness::new();
    h.setup("box", None).await.unwrap();
    let id = h.service.list().unwrap()[0].worker_id.clone();
    h.service.disconnect(&id).await.unwrap();
    let old_local = h.ports.world().forwards[0];
    {
        let mut world = h.ports.world();
        let old_remote = world.running_port.take().unwrap();
        world.busy_remote_ports.insert(old_remote);
        world.busy_local_ports.insert(old_local);
    }
    let again = h.service.reconnect(&id, None).await.unwrap();

    let new_local = {
        let world = h.ports.world();
        let new_remote = world.running_port.unwrap();
        assert!(!world.busy_remote_ports.contains(&new_remote));
        *world.forwards.last().unwrap()
    };
    assert_ne!(new_local, old_local);
    assert_eq!(again.base_url, format!("http://127.0.0.1:{new_local}"));
    h.service.disconnect(&id).await.unwrap();
    h.service.reconnect(&id, None).await.unwrap();
    assert_eq!(*h.ports.world().forwards.last().unwrap(), new_local);
}

#[tokio::test]
async fn a_dropped_forward_is_reported_and_a_disconnect_is_not() {
    let h = Harness::new();
    let setup = h.setup("box", None).await.unwrap();
    let id = setup.connection.worker_id.clone();

    h.ports.world().masters[0].send(true).unwrap();
    settle().await;
    assert_eq!(*h.dropped.lock().unwrap(), vec![id.clone()]);
    assert_eq!(h.service.list().unwrap()[0].base_url, None);

    let again = h.service.reconnect(&id, None).await.unwrap();
    assert_eq!(again.worker_id, id);
    assert_eq!(h.service.list().unwrap()[0].base_url, Some(again.base_url));
    h.service.disconnect(&id).await.unwrap();
    settle().await;
    assert_eq!(h.dropped.lock().unwrap().len(), 1);
    assert_eq!(h.service.list().unwrap()[0].base_url, None);
    assert!(*h.ports.world().masters[1].borrow());
}

#[tokio::test]
async fn unknown_workers_are_refused() {
    let h = Harness::new();
    assert_eq!(
        h.service.reconnect("nope", None).await.unwrap_err(),
        WorkerError::UnknownWorker
    );
    assert_eq!(
        h.service.disconnect("nope").await.unwrap_err(),
        WorkerError::UnknownWorker
    );
    assert!(h.remote_ops().is_empty());
}

#[tokio::test]
async fn a_worker_is_always_started_with_the_last_cloud_address_it_can_reach() {
    let h = Harness::new();
    let checked = h.service.check_server("box", None, None).await.unwrap();
    let id = checked.worker_id;
    h.service.install(&id).await.unwrap();
    let cloud = "https://cloud.example.com";
    h.service.start(&id, None).await.unwrap();
    h.service.start(&id, Some(cloud)).await.unwrap();
    for address in [None, Some("http://127.0.0.1:8787"), Some("https://a;id")] {
        h.service.reconnect(&id, address).await.unwrap();
    }
    let world = h.ports.world();
    let given: Vec<_> = world
        .ssh_calls
        .iter()
        .filter_map(|args| args.iter().position(|a| a == "start").map(|at| &args[at..]))
        .map(|start| start.get(3).map(String::as_str))
        .collect();
    assert_eq!(
        given,
        [None, Some(cloud), Some(cloud), Some(cloud), Some(cloud)]
    );
}
