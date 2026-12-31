//! A scripted helper for tests: it speaks the protocol on a real socket and
//! grants everything unless told otherwise.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_types::sync::LockExt as _;
use tokio::io::AsyncWriteExt as _;
use tokio::net::unix::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

use crate::frame::{FrameError, MAX_FRAME, MAX_REQUEST_FRAME, read_frame, write_frame};
use crate::peer::{PeerCheck, PeerError};
use crate::protocol::{FromHelper, PROTOCOL_VERSION, ToHelper};

mod script;

pub use script::{APP_NAME, IMAGE_BYTES, agreeable, always_allowed, image, image_base64, window};

/// Accepts any process, for a socket the test itself listens on.
pub struct AcceptAnyPeer;

impl PeerCheck for AcceptAnyPeer {
    fn check(&self, _stream: &UnixStream) -> Result<(), PeerError> {
        Ok(())
    }
}

type Script = Box<dyn FnMut(&ToHelper) -> Option<FromHelper> + Send>;

#[derive(Clone)]
enum Push {
    Message(Box<FromHelper>),
    Raw(Vec<u8>),
}

struct Inner {
    script: Mutex<Script>,
    received: watch::Sender<Vec<ToHelper>>,
    push: broadcast::Sender<Push>,
    silent: watch::Sender<bool>,
    protocol: u32,
    /// Held by the one daemon it serves.
    slot: tokio::sync::Mutex<()>,
    socket: PathBuf,
    over: CancellationToken,
}

pub struct FakeHelper {
    inner: Arc<Inner>,
}

impl FakeHelper {
    /// Listens on `socket`, in a folder made the way the daemon makes it.
    pub fn start(socket: &Path) -> std::io::Result<Self> {
        Self::start_version(socket, PROTOCOL_VERSION)
    }

    pub fn start_version(socket: &Path, protocol: u32) -> std::io::Result<Self> {
        if let Some(folder) = socket.parent() {
            mainframe_runtime::fs::create_private_dir_all(folder)?;
        }
        let listener = UnixListener::bind(socket)?;
        let inner = Arc::new(Inner {
            script: Mutex::new(Box::new(agreeable)),
            received: watch::Sender::new(Vec::new()),
            push: broadcast::channel(16).0,
            silent: watch::Sender::new(false),
            protocol,
            slot: tokio::sync::Mutex::new(()),
            socket: socket.to_owned(),
            over: CancellationToken::new(),
        });
        let accept = accept(listener, Arc::clone(&inner));
        tokio::spawn(inner.over.clone().run_until_cancelled_owned(accept));
        Ok(Self { inner })
    }

    /// Answers with `script` from now on; `None` never answers.
    pub fn script(&self, script: impl FnMut(&ToHelper) -> Option<FromHelper> + Send + 'static) {
        *self.inner.script.lock_recover() = Box::new(script);
    }

    pub fn event(&self, event: FromHelper) {
        self.push(Push::Message(Box::new(event)));
    }

    /// Puts bytes on the wire that need not be a frame.
    pub fn raw(&self, bytes: Vec<u8>) {
        self.push(Push::Raw(bytes));
    }

    fn push(&self, push: Push) {
        // Without a connection there is nobody to tell.
        drop(self.inner.push.send(push));
    }

    /// Stops the heartbeat but keeps the socket open, like a hung process.
    pub fn go_silent(&self) {
        self.inner.silent.send_replace(true);
    }

    /// Dies: the connection and the socket are gone.
    pub fn kill(&self) {
        self.inner.quit();
    }

    /// Waits until it quit by itself or was killed.
    pub async fn finished(&self) {
        self.inner.over.cancelled().await;
    }

    #[must_use]
    pub fn received(&self) -> Vec<ToHelper> {
        self.inner.received.borrow().clone()
    }

    /// Waits until what arrived so far matches; the caller sets the time limit.
    pub async fn wait_until(&self, matches: impl Fn(&[ToHelper]) -> bool) {
        let mut received = self.inner.received.subscribe();
        // The sender lives in `self`, so this can't fail.
        drop(received.wait_for(|all| matches(all)).await);
    }

    /// Waits until a message matches; the caller sets the time limit.
    pub async fn wait_for(&self, matches: impl Fn(&ToHelper) -> bool) {
        self.wait_until(|all| all.iter().any(&matches)).await;
    }
}

impl Drop for FakeHelper {
    fn drop(&mut self) {
        self.kill();
    }
}

impl Inner {
    fn quit(&self) {
        // Once: the path may belong to a successor by the time this drops.
        if !self.over.is_cancelled() {
            self.over.cancel();
            drop(std::fs::remove_file(&self.socket));
        }
    }
}

async fn accept(listener: UnixListener, inner: Arc<Inner>) {
    let mut connections = JoinSet::new();
    while let Ok((stream, _)) = listener.accept().await {
        let inner = Arc::clone(&inner);
        connections.spawn(async move {
            if let Err(error) = serve(stream, &inner).await {
                tracing::debug!(%error, "fake helper connection ended");
            }
        });
    }
}

/// The daemon's greeting stands in for the signature check: before it, a
/// connection takes nobody's place.
async fn serve(stream: UnixStream, inner: &Inner) -> Result<(), FrameError> {
    let mut push = inner.push.subscribe();
    let (mut reader, mut writer) = stream.into_split();
    let greeting = read_frame::<ToHelper>(&mut reader, MAX_REQUEST_FRAME).await?;
    let Ok(_slot) = inner.slot.try_lock() else {
        return Ok(());
    };
    let hello = FromHelper::Hello {
        protocol: inner.protocol,
        helper_version: "fake".into(),
        missing_permissions: Vec::new(),
    };
    write_frame(&mut writer, &hello, MAX_FRAME).await?;
    let ToHelper::Hello { protocol, .. } = greeting else {
        return Err(FrameError::Malformed);
    };
    inner.received.send_modify(|all| all.push(greeting));
    if protocol != inner.protocol {
        inner.quit();
        return Ok(());
    }
    let (reply, replies) = mpsc::unbounded_channel();
    let mut reading = std::pin::pin!(receive(reader, inner, reply));
    tokio::select! {
        end = &mut reading => end,
        // The daemon hung up, but what it said before that is still unread.
        _ = transmit(writer, inner, replies, &mut push) => reading.await,
    }
}

async fn receive(
    mut reader: OwnedReadHalf,
    inner: &Inner,
    reply: mpsc::UnboundedSender<FromHelper>,
) -> Result<(), FrameError> {
    loop {
        let message = read_frame::<ToHelper>(&mut reader, MAX_REQUEST_FRAME).await?;
        if let Some(answer) = (inner.script.lock_recover())(&message) {
            drop(reply.send(answer));
        }
        inner.received.send_modify(|all| all.push(message));
    }
}

async fn transmit(
    mut writer: OwnedWriteHalf,
    inner: &Inner,
    mut replies: mpsc::UnboundedReceiver<FromHelper>,
    push: &mut broadcast::Receiver<Push>,
) -> Result<(), FrameError> {
    let mut beat = tokio::time::interval(Duration::from_millis(50));
    loop {
        let message = tokio::select! {
            Some(answer) = replies.recv() => answer,
            Ok(pushed) = push.recv() => match pushed {
                Push::Message(event) => *event,
                Push::Raw(bytes) => {
                    writer.write_all(&bytes).await?;
                    continue;
                }
            },
            _ = beat.tick() => {
                if *inner.silent.borrow() {
                    continue;
                }
                FromHelper::Ping
            }
        };
        write_frame(&mut writer, &message, MAX_FRAME).await?;
    }
}
