use mainframe_branch_channel::{Binding, Device, Grant};
use mainframe_db::branch_sources::Source;
use reqwest::{Client, StatusCode, Url};
use serde_json::{Value, json};
use std::time::Duration;

#[derive(Clone)]
pub(crate) struct Cloud {
    client: Client,
    pub endpoint: String,
}

pub(super) enum Failure {
    Gone,
    Closed,
    Unavailable,
}

impl Cloud {
    pub fn configured() -> Option<Self> {
        let address = std::env::var("MAINFRAME_BRANCH_CLOUD_URL")
            .ok()
            .or_else(|| option_env!("VITE_MAINFRAME_CLOUD_URL").map(str::to_owned))?;
        Self::new(&address)
    }

    pub fn new(address: &str) -> Option<Self> {
        let url = Url::parse(address).ok()?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !(url.scheme() == "https" || (url.scheme() == "http" && local))
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return None;
        }
        let client = Client::builder()
            .timeout(Duration::from_secs(4))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .ok()?;
        Some(Self {
            client,
            endpoint: format!("{}/v1/branch-source", url.as_str().trim_end_matches('/')),
        })
    }

    async fn call(&self, s: &Source, mut body: Value) -> Result<Value, Failure> {
        if self.endpoint != s.endpoint {
            return Err(Failure::Unavailable);
        }
        body["sourceId"] = json!(s.source_id);
        body["ticket"] = json!(s.ticket);
        let mut response = self
            .client
            .post(&self.endpoint)
            .json(&body)
            .send()
            .await
            .map_err(|_| Failure::Unavailable)?;
        let status = response.status();
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| Failure::Unavailable)? {
            if bytes.len() + chunk.len() > 4 * 1024 * 1024 {
                return Err(Failure::Unavailable);
            }
            bytes.extend_from_slice(&chunk);
        }
        let mut value: Value = serde_json::from_slice(&bytes).map_err(|_| Failure::Unavailable)?;
        match status {
            StatusCode::NOT_FOUND if value["code"] == "share_not_found" => Err(Failure::Gone),
            StatusCode::NOT_FOUND | StatusCode::CONFLICT => Err(Failure::Closed),
            StatusCode::OK if value.get("data").is_some() => Ok(value["data"].take()),
            _ => Err(Failure::Unavailable),
        }
    }

    pub(super) async fn pending(
        &self,
        s: &Source,
        dir: &std::path::Path,
    ) -> Result<Vec<Grant>, Failure> {
        let device = Device::load(dir).await.map_err(|_| Failure::Unavailable)?;
        let data = self
            .call(
                s,
                json!({"action":"pending","publicKey":device.public_key()}),
            )
            .await?;
        serde_json::from_value(data).map_err(|_| Failure::Unavailable)
    }

    pub(super) async fn check(&self, s: &Source, offer: &Grant) -> Result<(), Failure> {
        let data = self
            .call(
                s,
                json!({"action":"check","connectionId":offer.connection_id}),
            )
            .await?;
        if serde_json::from_value::<Binding>(data).map_err(|_| Failure::Closed)? != offer.binding {
            return Err(Failure::Closed);
        }
        Ok(())
    }

    /// The share as Cloud holds it now.
    pub(super) async fn describe<T: serde::de::DeserializeOwned>(
        &self,
        s: &Source,
    ) -> Result<T, Failure> {
        let data = self.call(s, json!({"action":"describe"})).await?;
        serde_json::from_value(data).map_err(|_| Failure::Unavailable)
    }

    /// What the share's audience reads in its lists.
    pub(super) async fn title(&self, s: &Source, title: &str) -> Result<(), Failure> {
        self.call(s, json!({"action":"title","title":title}))
            .await?;
        Ok(())
    }

    /// `reason` is for the viewers, when the owner didn't end the share.
    pub(super) async fn end(&self, s: &Source, reason: Option<&str>) -> Result<(), Failure> {
        let mut body = json!({"action":"end"});
        if let Some(reason) = reason {
            body["reason"] = json!(reason);
        }
        self.call(s, body).await?;
        Ok(())
    }
}
