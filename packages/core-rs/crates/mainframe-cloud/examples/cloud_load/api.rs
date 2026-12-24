use crate::Failure;
use reqwest::{Client, Method};
use serde_json::Value;
use tokio::net::TcpStream;
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async, tungstenite::client::IntoClientRequest,
};

pub(crate) type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[derive(Clone)]
pub(crate) struct Api {
    base: String,
    http: Client,
    tokens: Vec<String>,
}

impl Api {
    pub(crate) fn new(url: &str, tokens: Vec<String>) -> Result<Self, Failure> {
        Ok(Self {
            base: url.into(),
            http: Client::builder().no_proxy().build()?,
            tokens,
        })
    }

    /// `person` is an index into the seeded sessions. Worker calls carry none.
    pub(crate) async fn call(
        &self,
        method: Method,
        person: Option<usize>,
        path: &str,
        body: Option<&Value>,
    ) -> Result<Value, Failure> {
        let mut request = self.http.request(method, format!("{}{path}", self.base));
        if let Some(person) = person {
            request = request.bearer_auth(&self.tokens[person]);
        }
        if let Some(body) = body {
            request = request.json(body);
        }
        let response = request.send().await?;
        let status = response.status();
        let mut answer: Value = response.json().await?;
        if !status.is_success() {
            return Err(format!("{path}: {status} {}", answer["code"]).into());
        }
        Ok(answer["data"].take())
    }

    pub(crate) async fn post(
        &self,
        person: Option<usize>,
        path: &str,
        body: Value,
    ) -> Result<Value, Failure> {
        self.call(Method::POST, person, path, Some(&body)).await
    }

    pub(crate) async fn relay(&self, ticket: &str) -> Result<Socket, Failure> {
        let url = format!("{}/v1/relay", self.base.replacen("http", "ws", 1));
        let mut request = url.into_client_request()?;
        let value = format!("Bearer {ticket}").parse()?;
        request.headers_mut().insert("authorization", value);
        Ok(connect_async(request).await?.0)
    }
}
