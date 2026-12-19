use super::error::WorkerError;
use super::provider_fakes::Cli;
use super::providers::{Account, Provider};
use super::service_fakes::Harness;

async fn paired(h: &Harness) -> String {
    let setup = h.service.setup("dev@box.example", None).await.unwrap();
    h.ports.world().ssh_calls.clear();
    setup.connection.worker_id
}

#[tokio::test]
async fn a_new_worker_reports_both_providers_missing() {
    let h = Harness::new();
    let id = paired(&h).await;

    let statuses = h.service.providers(&id).await.unwrap();

    assert_eq!(statuses.len(), 2);
    assert!(statuses
        .iter()
        .all(|s| !s.installed && s.account == Account::Unknown));
    let call = h.ports.world().ssh_calls[0].clone();
    let dash = call.iter().position(|a| a == "--").unwrap();
    assert_eq!(
        &call[dash + 1..],
        ["dev@box.example", "/bin/sh", "-s", "--", "check"]
    );
}

#[tokio::test]
async fn installing_runs_once_and_then_needs_a_sign_in() {
    let h = Harness::new();
    let id = paired(&h).await;

    let claude = h
        .service
        .install_provider(&id, Provider::Claude)
        .await
        .unwrap();
    assert!(claude.installed);
    assert_eq!(claude.account, Account::SignedOut);
    let again = h
        .service
        .install_provider(&id, Provider::Claude)
        .await
        .unwrap();
    assert_eq!(again, claude);
    assert_eq!(h.ports.world().providers.installs, ["claude"]);

    h.ports.world().providers.claude = Cli {
        installed: true,
        signed_in: true,
    };
    let statuses = h.service.providers(&id).await.unwrap();
    assert_eq!(statuses[0].account, Account::SignedIn);
    assert!(!statuses[1].installed);
}

#[tokio::test]
async fn a_failed_installer_is_reported_without_its_output() {
    let h = Harness::new();
    let id = paired(&h).await;
    h.ports.world().providers.installer_fails = true;

    let err = h
        .service
        .install_provider(&id, Provider::Codex)
        .await
        .unwrap_err();

    assert_eq!(err, WorkerError::ProviderInstallFailed);
    assert_eq!(err.code(), "provider-install-failed");
}

#[tokio::test]
async fn provider_actions_need_a_worker_set_up_on_this_mac() {
    let h = Harness::new();
    assert_eq!(
        h.service.providers("nope").await,
        Err(WorkerError::UnknownWorker)
    );
    assert_eq!(
        h.service.install_provider("nope", Provider::Codex).await,
        Err(WorkerError::UnknownWorker)
    );
    assert_eq!(
        h.service.sign_in_args("nope", Provider::Claude),
        Err(WorkerError::UnknownWorker)
    );
    assert!(h.ports.world().ssh_calls.is_empty());
}

#[tokio::test]
async fn sign_in_targets_the_stored_login_with_the_clis_own_command() {
    let h = Harness::new();
    let id = paired(&h).await;

    for (provider, command) in [
        (Provider::Claude, "exec claude auth login'"),
        (Provider::Codex, "exec codex login --device-auth'"),
    ] {
        let args = h.service.sign_in_args(&id, provider).unwrap();
        assert_eq!(args[args.len() - 2], "dev@box.example");
        assert!(args.last().unwrap().ends_with(command), "{args:?}");
    }
    assert!(h.ports.world().ssh_calls.is_empty());
}

#[tokio::test]
async fn ssh_failures_during_a_check_map_to_fixed_errors() {
    let h = Harness::new();
    let id = paired(&h).await;
    h.ports.world().ssh_stderr = Some("dev@box: Permission denied (publickey).".into());

    assert_eq!(
        h.service.providers(&id).await,
        Err(WorkerError::KeyLoginFailed)
    );
}
