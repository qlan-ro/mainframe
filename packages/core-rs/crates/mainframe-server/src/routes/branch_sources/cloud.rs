use mainframe_db::branch_sources::Source;
use reqwest::{Client, StatusCode, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

#[derive(Clone)]
pub(crate) struct Cloud {
    client: Client,
    pub(super) endpoint: String,
    pub(super) local_service: bool,
}

pub(super) enum Failure {
    Gone,
    Closed,
    Unavailable,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Offer {
    pub connection_id: String,
    pub viewer_membership_id: String,
    pub sdp: String,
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
            local_service: local,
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

    pub(super) async fn pending(&self, s: &Source) -> Result<Vec<Offer>, Failure> {
        let data = self.call(s, json!({"action":"pending"})).await?;
        serde_json::from_value(data).map_err(|_| Failure::Unavailable)
    }

    pub(super) async fn answer(&self, s: &Source, id: &str, sdp: &str) -> Result<(), Failure> {
        self.call(
            s,
            json!({"action":"answer","connectionId":id,"description":{"sdp":sdp}}),
        )
        .await?;
        Ok(())
    }

    pub(super) async fn check(&self, s: &Source, offer: &Offer) -> Result<(), Failure> {
        let data = self
            .call(
                s,
                json!({"action":"check","connectionId":offer.connection_id}),
            )
            .await?;
        if data["viewerMembershipId"] != offer.viewer_membership_id || !data["answer"].is_string() {
            return Err(Failure::Closed);
        }
        Ok(())
    }

    pub(super) async fn end(&self, s: &Source) -> Result<(), Failure> {
        self.call(s, json!({"action":"end"})).await?;
        Ok(())
    }

    pub(super) async fn close(&self, s: &Source, id: &str) {
        /* expected */
        let _ = self
            .call(s, json!({"action":"close","connectionId":id}))
            .await;
    }
}
