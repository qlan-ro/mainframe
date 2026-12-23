use crate::{
    Device, Error, Grant, Kind, Side,
    device::{decode, noise},
};
use futures_util::{SinkExt, StreamExt};
use reqwest::Url;
use tokio::{
    net::TcpStream,
    time::{Duration, timeout},
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, client_async_tls_with_config,
    tungstenite::{Message, client::IntoClientRequest, protocol::WebSocketConfig},
};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;
const TIMEOUT: Duration = Duration::from_secs(20);
const MAX: usize = 33 * 1024;

async fn dial(endpoint: &str, ticket: &str) -> Result<Socket, Error> {
    let mut url = Url::parse(endpoint).map_err(|_| Error::Protocol)?;
    let scheme = match (url.scheme(), url.host_str()) {
        ("https", Some(_)) => "wss",
        ("http", Some("localhost" | "127.0.0.1" | "[::1]")) => "ws",
        _ => return Err(Error::Protocol),
    };
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(Error::Protocol);
    }
    url.set_scheme(scheme).map_err(|_| Error::Protocol)?;
    url.set_path("/v1/relay");
    let host = url
        .host_str()
        .ok_or(Error::Protocol)?
        .trim_matches(['[', ']']);
    let mut request = url
        .as_str()
        .into_client_request()
        .map_err(|_| Error::Protocol)?;
    request.headers_mut().insert(
        "authorization",
        format!("Bearer {ticket}")
            .parse()
            .map_err(|_| Error::Protocol)?,
    );
    let stream =
        TcpStream::connect((host, url.port_or_known_default().ok_or(Error::Protocol)?)).await?;
    stream.set_nodelay(true)?;
    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX))
        .max_frame_size(Some(MAX))
        .read_buffer_size(8192)
        .write_buffer_size(0)
        .max_write_buffer_size(MAX + 128);
    client_async_tls_with_config(request, stream, Some(config), None)
        .await
        .map(|p| p.0)
        .map_err(|_| Error::Closed)
}

async fn read(ws: &mut Socket) -> Result<Vec<u8>, Error> {
    loop {
        match ws.next().await {
            Some(Ok(Message::Binary(data))) => return Ok(data.to_vec()),
            Some(Ok(Message::Ping(_))) => ws.flush().await.map_err(|_| Error::Closed)?,
            Some(Ok(Message::Pong(_))) => {}
            _ => return Err(Error::Closed),
        }
    }
}

async fn write(ws: &mut Socket, mut buf: Vec<u8>, n: usize) -> Result<(), Error> {
    buf.truncate(n);
    ws.send(Message::binary(buf))
        .await
        .map_err(|_| Error::Closed)
}

pub struct Channel {
    ws: Socket,
    state: snow::TransportState,
    pub(crate) kind: Kind,
    pub(crate) side: Side,
}

impl Device {
    pub async fn connect(
        &self,
        endpoint: &str,
        grant: &Grant,
        side: Side,
    ) -> Result<Channel, Error> {
        timeout(TIMEOUT, self.open(endpoint, grant, side))
            .await
            .map_err(|_| Error::Closed)?
    }

    async fn open(&self, endpoint: &str, grant: &Grant, side: Side) -> Result<Channel, Error> {
        let b = &grant.binding;
        let (local, remote) = match side {
            Side::Owner => (&b.owner, &b.viewer),
            Side::Viewer => (&b.viewer, &b.owner),
        };
        if local.public_key != self.public_key() {
            return Err(Error::Identity);
        }
        self.check(remote, false).await?;
        let prologue = serde_json::to_vec(&("mainframe/relay/1", b, &grant.connection_id))
            .map_err(|_| Error::Protocol)?;
        let key = decode(&remote.public_key)?;
        let builder = noise()?
            .local_private_key(self.private())?
            .remote_public_key(&key)?
            .prologue(&prologue)?;
        let mut exchange = match side {
            Side::Viewer => builder.build_initiator()?,
            Side::Owner => builder.build_responder()?,
        };
        let mut ws = dial(endpoint, &grant.ticket).await?;
        while !exchange.is_handshake_finished() {
            if exchange.is_my_turn() {
                let mut buf = vec![0; 128];
                let n = exchange.write_message(&[], &mut buf)?;
                write(&mut ws, buf, n).await?;
            } else {
                let packet = read(&mut ws).await?;
                if packet.len() != 48 || exchange.read_message(&packet, &mut [0; 128])? != 0 {
                    return Err(Error::Identity);
                }
            }
        }
        let state = exchange.into_transport_mode()?;
        self.check(remote, true).await?;
        Ok(Channel {
            ws,
            state,
            kind: b.kind,
            side,
        })
    }
}

impl Channel {
    pub(crate) async fn send(&mut self, bytes: &[u8]) -> Result<(), Error> {
        let mut buf = vec![0; bytes.len() + 16];
        let n = self.state.write_message(bytes, &mut buf)?;
        timeout(TIMEOUT, write(&mut self.ws, buf, n))
            .await
            .map_err(|_| Error::Closed)?
    }
    pub(crate) async fn recv(&mut self) -> Result<Vec<u8>, Error> {
        let bytes = timeout(TIMEOUT, read(&mut self.ws))
            .await
            .map_err(|_| Error::Closed)??;
        let mut buf = vec![0; bytes.len()];
        let n = self.state.read_message(&bytes, &mut buf)?;
        buf.truncate(n);
        Ok(buf)
    }
}
