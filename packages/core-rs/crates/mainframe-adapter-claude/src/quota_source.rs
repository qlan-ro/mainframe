use crate::quota_pull::{PullClaudeQuotaDeps, pull_claude_quota, usage_reader};
use mainframe_adapter_api::{AdapterError, BoxFuture, QuotaSource};
use mainframe_types::adapter::ProviderQuota;

pub struct Source;
impl QuotaSource for Source {
    fn pull(
        &self,
        binary: String,
        path: String,
    ) -> BoxFuture<'_, Result<ProviderQuota, AdapterError>> {
        Box::pin(async move {
            pull_claude_quota(PullClaudeQuotaDeps {
                run_usage: usage_reader(binary, path),
                read_identity: None,
                now: mainframe_types::time::now_ms(),
            })
            .await
        })
    }
    fn identity(&self) -> BoxFuture<'_, Option<String>> {
        Box::pin(async {
            let identity = crate::trust_store::read_claude_account_identity(None).await;
            (identity != crate::trust_store::CLAUDE_IDENTITY_TRANSIENT).then_some(identity)
        })
    }
}
