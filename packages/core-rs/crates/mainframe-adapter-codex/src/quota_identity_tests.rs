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
