use super::*;
use serde_json::{Value, json};

#[tokio::test]
async fn each_kind_of_account_names_its_own_quota_bucket() {
    let chatgpt = |email: Option<&str>| {
        Some(Account::Chatgpt {
            email: email.map(Into::into),
            plan_type: Some("plus".into()),
        })
    };
    let bedrock = Account::AmazonBedrock {
        credential_source: Some("env".into()),
    };
    let auth = json!({"tokens":{"account_id":"uuid-456"}});
    let absent = || Some(Value::Null);
    for (name, account, auth_file, expected) in [
        (
            "email",
            chatgpt(Some("a@b.com")),
            Some(auth.clone()),
            "a@b.com",
        ),
        ("no email", chatgpt(None), Some(auth), "uuid-456"),
        ("api key", Some(Account::ApiKey), absent(), "apiKey"),
        ("bedrock", Some(bedrock), absent(), "bedrock"),
        ("no account", None, absent(), CODEX_IDENTITY_UNKNOWN),
        ("no ids", chatgpt(None), absent(), CODEX_IDENTITY_TRANSIENT),
        (
            "unreadable auth.json",
            Some(Account::ApiKey),
            None,
            CODEX_IDENTITY_TRANSIENT,
        ),
    ] {
        let read_account: Box<ReadAccount> = Box::new(move || {
            let account = account.clone();
            Box::pin(async move { Ok(account) })
        });
        let read_auth_file: Box<ReadAuthFile> = Box::new(move || {
            let unreadable = || AdapterError::Message("EACCES".into());
            let file = auth_file.clone().ok_or_else(unreadable);
            Box::pin(async move { Ok(serde_json::from_value(file?)?) })
        });
        let identity = read_codex_account_identity(ReadCodexAccountIdentityDeps {
            read_account: &read_account,
            read_auth_file: Some(&read_auth_file),
        })
        .await;
        assert_eq!(identity, expected, "{name}");
    }
}

#[tokio::test]
async fn the_disk_identity_comes_from_the_owner_codex_home() {
    let user = tempfile::tempdir().unwrap();
    let custom = tempfile::tempdir().unwrap();
    std::fs::create_dir(user.path().join(".codex")).unwrap();
    for (dir, account) in [
        (user.path().join(".codex"), "acct-default"),
        (custom.path().to_path_buf(), "acct-custom"),
    ] {
        let auth = json!({"tokens":{"account_id":account}});
        std::fs::write(dir.join("auth.json"), auth.to_string()).unwrap();
    }
    for (case, env, expected) in [
        (
            "CODEX_HOME set",
            Some(custom.path().as_os_str()),
            "acct-custom",
        ),
        ("CODEX_HOME empty", Some("".as_ref()), "acct-default"),
        ("CODEX_HOME unset", None, "acct-default"),
    ] {
        let owner = crate::home::owner_home_from(env.map(Into::into), Some(user.path().into()));
        assert_eq!(identity_from_owner_home(owner).await, expected, "{case}");
    }
}
