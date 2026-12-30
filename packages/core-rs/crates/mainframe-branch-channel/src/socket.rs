use crate::{
    Device, Error, Grant, Kind, Refusal, Side,
    device::{decode, noise},
    removal::Watch,
    trust,
};
use futures_util::{SinkExt, StreamExt};
use reqwest::Url;
use rustls_platform_verifier::BuilderVerifierExt;
use std::sync::Arc;
use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpStream,
    time::{Duration, timeout},
};
use tokio_rustls::{
    TlsConnector,
    rustls::{ClientConfig, crypto::aws_lc_rs, pki_types::ServerName},
};
use tokio_tungstenite::{
    WebSocketStream, client_async_with_config,
    tungstenite::{
        Message,
        client::IntoClientRequest,
        protocol::{CloseFrame, WebSocketConfig},
    },
};

trait Io: AsyncRead + AsyncWrite + Unpin + Send + Sync {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send + Sync> Io for T {}

type Socket = WebSocketStream<Box<dyn Io>>;
/// WebSocket close code: the device that closes has not confirmed the other one.
pub const UNVERIFIED: u16 = 4001;
const TIMEOUT: Duration = Duration::from_secs(20);
const MAX: usize = 33 * 1024;

/// Trusts what the operating system trusts, like the other Cloud requests.
async fn secure(host: &str, stream: TcpStream) -> Result<Box<dyn Io>, Error> {
    let provider = Arc::new(aws_lc_rs::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .and_then(|builder| builder.with_platform_verifier())
        .map_err(std::io::Error::other)?
        .with_no_client_auth();
    let name = ServerName::try_from(host.to_owned()).map_err(|_| Error::Protocol)?;
    let connector = TlsConnector::from(Arc::new(config));
    Ok(Box::new(connector.connect(name, stream).await?))
}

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
    let stream = match scheme {
        "wss" => secure(host, stream).await?,
        _ => Box::new(stream),
    };
    client_async_with_config(request, stream, Some(config))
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
            Some(Ok(Message::Close(Some(frame)))) if u16::from(frame.code) == UNVERIFIED => {
                return Err(Error::Refused);
            }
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
    trust: Watch,
    state: snow::TransportState,
    pub(crate) kind: Kind,
    pub(crate) side: Side,
    pub(crate) incoming: Option<(usize, Vec<u8>)>,
}

/// Tells the other device to show its code. Carries no content, and a lost signal only delays the next try.
async fn decline(endpoint: String, ticket: String) {
    let signal = async {
        let mut ws = dial(&endpoint, &ticket).await?;
        let frame = CloseFrame {
            code: UNVERIFIED.into(),
            reason: "".into(),
        };
        ws.close(Some(frame)).await.map_err(|_| Error::Closed)?;
        while let Some(Ok(_)) = ws.next().await {}
        Ok::<_, Error>(())
    };
    drop(timeout(TIMEOUT, signal).await);
}

async fn handshake(
    ws: &mut Socket,
    mut exchange: snow::HandshakeState,
) -> Result<snow::TransportState, Error> {
    while !exchange.is_handshake_finished() {
        if exchange.is_my_turn() {
            let mut buf = vec![0; 128];
            let n = exchange.write_message(&[], &mut buf)?;
            write(ws, buf, n).await?;
        } else {
            let packet = read(ws).await?;
            if packet.len() != 48 || exchange.read_message(&packet, &mut [0; 128])? != 0 {
                return Err(Error::Identity);
            }
        }
    }
    Ok(exchange.into_transport_mode()?)
}

impl Device {
    /// Opens a stream to a device this one already trusts. For an unknown key it sends
    /// only a refusal, so the other person can compare the code too.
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
        let mut trusted = self.watch(grant.binding.ends(side).1)?;
        if let Err(error) = self.authorize(grant, side).await {
            if matches!(error, Error::Unverified(_)) {
                tokio::spawn(decline(endpoint.into(), grant.ticket.clone()));
            }
            return Err(error);
        }
        let binding = &grant.binding;
        let (_, remote) = binding.ends(side);
        let prologue = serde_json::to_vec(&("mainframe/relay/1", binding, &grant.connection_id))
            .map_err(|_| Error::Protocol)?;
        let key = decode(&remote.public_key)?;
        let builder = noise()?
            .local_private_key(self.private())?
            .remote_public_key(&key)?
            .prologue(&prologue)?;
        let exchange = match side {
            Side::Viewer => builder.build_initiator()?,
            Side::Owner => builder.build_responder()?,
        };
        let mut ws = dial(endpoint, &grant.ticket).await?;
        let state = match trusted.guard(handshake(&mut ws, exchange)).await {
            Err(Error::Refused) => return Err(self.refused(grant, side).await?),
            state => state?,
        };
        let peer = remote.clone();
        self.stored(move |dir| trust::settle(dir, &peer)).await?;
        Ok(Channel {
            ws,
            trust: trusted,
            state,
            kind: binding.kind,
            side,
            incoming: None,
        })
    }

    /// The other person still has to confirm this device. An owner lists the viewer, so it can show the code.
    async fn refused(&self, grant: &Grant, side: Side) -> Result<Error, Error> {
        let (local, remote) = grant.binding.ends(side);
        if side == Side::Viewer {
            let code = trust::code(local, remote)?;
            let peer = remote.clone();
            return Ok(Error::WaitingForOwner(Box::new(Refusal { code, peer })));
        }
        let grant = grant.clone();
        self.stored(move |dir| trust::note(dir, &grant, side, true))
            .await?;
        Ok(Error::Refused)
    }
}

impl Channel {
    pub(crate) async fn send(&mut self, bytes: &[u8]) -> Result<(), Error> {
        let mut buf = vec![0; bytes.len() + 16];
        let n = self.state.write_message(bytes, &mut buf)?;
        let write = async {
            timeout(TIMEOUT, write(&mut self.ws, buf, n))
                .await
                .map_err(|_| Error::Closed)?
        };
        self.trust.guard(write).await
    }
    pub(crate) async fn recv(&mut self) -> Result<Vec<u8>, Error> {
        let read = async {
            timeout(TIMEOUT, read(&mut self.ws))
                .await
                .map_err(|_| Error::Closed)?
        };
        let bytes = self.trust.guard(read).await?;
        let mut buf = vec![0; bytes.len()];
        let n = self.state.read_message(&bytes, &mut buf)?;
        buf.truncate(n);
        Ok(buf)
    }
}
