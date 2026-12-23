//! A scripted helper for tests: it speaks the protocol on a real socket and
//! grants everything unless told otherwise.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_types::computer::ComputerApp;
use mainframe_types::sync::LockExt as _;
use tokio::io::AsyncWriteExt as _;
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::{broadcast, watch};
use tokio_util::sync::CancellationToken;

use crate::frame::{MAX_FRAME, MAX_REQUEST_FRAME, read_frame, write_frame};
use crate::peer::{PeerCheck, PeerError};
use crate::protocol::{
    AppAnswer, Element, FromHelper, Observation, Outcome, OutcomeStatus, PROTOCOL_VERSION, Private,
    ToHelper, WindowImage,
};

/// What every fake window image holds, so a test can look for it anywhere.
pub const IMAGE_BYTES: &[u8] = b"\x89PNG\r\n\x1a\nfake window pixels nobody may keep";
pub const APP_NAME: &str = "Notes";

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
}

pub struct FakeHelper {
    inner: Arc<Inner>,
    socket: PathBuf,
    alive: CancellationToken,
}

#[must_use]
pub fn image_base64() -> String {
    STANDARD.encode(IMAGE_BYTES)
}

/// A window with a Save button `e1` and a Title field `e2`.
#[must_use]
pub fn window(observation_id: &str) -> Observation {
    let element = |id: &str, role: &str, label: &str| Element {
        id: id.into(),
        role: role.into(),
        label: Private(label.into()),
        value: None,
        frame: [0, 0, 80, 20],
        enabled: true,
    };
    Observation {
        observation_id: observation_id.into(),
        image: WindowImage {
            mime_type: "image/png".into(),
            width: 800,
            height: 600,
            data: Private(image_base64()),
        },
        elements: vec![
            element("e1", "button", "Save"),
            element("e2", "textField", "Title"),
        ],
        truncated: false,
    }
}

/// The default script: grants what is asked, shows [`window`], does everything.
#[must_use]
pub fn agreeable(message: &ToHelper) -> Option<FromHelper> {
    Some(match message {
        ToHelper::Status { id } => FromHelper::Status {
            id: *id,
            missing_permissions: Vec::new(),
        },
        ToHelper::RequestApp { id, mode, .. } => FromHelper::Answer {
            id: *id,
            answer: AppAnswer::Granted {
                grant_id: format!("g{id}"),
                app: ComputerApp {
                    name: APP_NAME.into(),
                    bundle_id: "com.apple.Notes".into(),
                },
                mode: *mode,
            },
        },
        ToHelper::Observe { id, .. } => FromHelper::Observed {
            id: *id,
            observation: window(&format!("o{id}")),
        },
        ToHelper::Act { id, actions, .. } => FromHelper::Acted {
            id: *id,
            outcomes: vec![
                Outcome {
                    status: OutcomeStatus::Done,
                    reason: None
                };
                actions.len()
            ],
        },
        _ => return None,
    })
}

impl FakeHelper {
    /// Listens on `socket`, in a folder made the way the daemon makes it.
    pub fn start(socket: &Path) -> std::io::Result<Self> {
        if let Some(folder) = socket.parent() {
            mainframe_runtime::fs::create_private_dir_all(folder)?;
        }
        let listener = UnixListener::bind(socket)?;
        let inner = Arc::new(Inner {
            script: Mutex::new(Box::new(agreeable)),
            received: watch::Sender::new(Vec::new()),
            push: broadcast::channel(16).0,
            silent: watch::Sender::new(false),
        });
        let alive = CancellationToken::new();
        let accept = accept(listener, Arc::clone(&inner));
        tokio::spawn(alive.clone().run_until_cancelled_owned(accept));
        Ok(Self {
            inner,
            socket: socket.to_owned(),
            alive,
        })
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
        // Once: the path may belong to a successor by the time this drops.
        if !self.alive.is_cancelled() {
            self.alive.cancel();
            drop(std::fs::remove_file(&self.socket));
        }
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

async fn accept(listener: UnixListener, inner: Arc<Inner>) {
    // One connection at a time, like the real helper.
    while let Ok((stream, _)) = listener.accept().await {
        if let Err(error) = serve(stream, &inner).await {
            tracing::debug!(%error, "fake helper connection ended");
        }
    }
}

async fn serve(stream: UnixStream, inner: &Inner) -> Result<(), crate::frame::FrameError> {
    let mut push = inner.push.subscribe();
    let (mut reader, mut writer) = stream.into_split();
    let hello = FromHelper::Hello {
        protocol: PROTOCOL_VERSION,
        helper_version: "fake".into(),
        missing_permissions: Vec::new(),
    };
    write_frame(&mut writer, &hello, MAX_FRAME).await?;
    let (reply, mut replies) = tokio::sync::mpsc::unbounded_channel();
    let receive = async {
        loop {
            let message = read_frame::<ToHelper>(&mut reader, MAX_REQUEST_FRAME).await?;
            if let Some(answer) = (inner.script.lock_recover())(&message) {
                drop(reply.send(answer));
            }
            inner.received.send_modify(|all| all.push(message));
        }
    };
    let transmit = async {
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
    };
    tokio::select! {
        end = receive => end,
        end = transmit => end,
    }
}
