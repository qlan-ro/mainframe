use std::collections::VecDeque;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use str0m::channel::ChannelId;
use str0m::net::{Protocol, Receive, Transmit};
use str0m::{Event, IceConnectionState, Input, Output, Rtc};
use tokio::net::UdpSocket;
use tokio::sync::mpsc::error::TrySendError;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinSet;

use crate::{CHUNK, ChannelError, Command, State};

const HIGH_WATER: usize = CHUNK * 8;
const LOW_WATER: usize = CHUNK * 2;
const OPEN_DEADLINE: Duration = Duration::from_secs(15);
const FRAME_DEADLINE: Duration = Duration::from_secs(15);
const DRAIN_DEADLINE: Duration = Duration::from_millis(500);
const MAX_QUEUED: usize = 4;
const DATAGRAM: usize = 2048;
const INBOX: usize = 256;
const END: &[u8] = b"end";

type Datagram = (SocketAddr, SocketAddr, Vec<u8>, Instant);

/// Keeps str0m and its DTLS/SCTP crates from logging candidates or payloads.
pub(super) fn quiet<T>(f: impl FnOnce() -> T) -> T {
    tracing::subscriber::with_default(tracing::subscriber::NoSubscriber::default(), f)
}

struct Outgoing {
    frame: Vec<u8>,
    offset: usize,
    done: oneshot::Sender<Result<(), ChannelError>>,
    deadline: Instant,
}

struct Driver {
    rtc: Rtc,
    id: ChannelId,
    sockets: Vec<(SocketAddr, Arc<UdpSocket>)>,
    state: watch::Sender<State>,
    queue: VecDeque<Outgoing>,
    open_by: Instant,
    drain_by: Option<Instant>,
    done: bool,
}

pub(crate) async fn run(
    rtc: Rtc,
    id: ChannelId,
    sockets: Vec<UdpSocket>,
    mut commands: mpsc::Receiver<Command>,
    state: watch::Sender<State>,
) {
    let (inbox_tx, mut inbox) = mpsc::channel(INBOX);
    let mut readers = JoinSet::new();
    let mut bound = Vec::with_capacity(sockets.len());
    for socket in sockets {
        let socket = Arc::new(socket);
        if let Ok(local) = socket.local_addr() {
            readers.spawn(read(local, Arc::clone(&socket), inbox_tx.clone()));
            bound.push((local, socket));
        }
    }
    drop(inbox_tx);
    let mut d = Driver::new(rtc, id, bound, state);
    while d.alive() {
        let wake = tokio::time::Instant::from_std(d.step());
        if !d.alive() {
            break;
        }
        tokio::select! {
            Some(datagram) = inbox.recv() => d.receive(datagram),
            command = commands.recv(), if d.drain_by.is_none() => d.command(command),
            () = tokio::time::sleep_until(wake) => d.tick(),
        }
    }
    d.close();
}

async fn read(local: SocketAddr, socket: Arc<UdpSocket>, inbox: mpsc::Sender<Datagram>) {
    let mut buf = vec![0; DATAGRAM];
    loop {
        let (n, source) = match socket.recv_from(&mut buf).await {
            Ok(received) => received,
            Err(e)
                if matches!(
                    e.kind(),
                    ErrorKind::ConnectionReset | ErrorKind::ConnectionRefused
                ) =>
            {
                continue;
            }
            Err(_) => return,
        };
        let datagram = (local, source, buf[..n].to_vec(), Instant::now());
        if let Err(TrySendError::Closed(_)) = inbox.try_send(datagram) {
            return;
        }
    }
}

impl Driver {
    fn new(
        rtc: Rtc,
        id: ChannelId,
        sockets: Vec<(SocketAddr, Arc<UdpSocket>)>,
        state: watch::Sender<State>,
    ) -> Self {
        Self {
            rtc,
            id,
            sockets,
            state,
            queue: VecDeque::new(),
            open_by: Instant::now() + OPEN_DEADLINE,
            drain_by: None,
            done: false,
        }
    }

    fn alive(&self) -> bool {
        !self.done && self.drain_by.is_none_or(|by| Instant::now() < by)
    }

    fn step(&mut self) -> Instant {
        self.check_deadlines(Instant::now());
        let mut wake = self.drain();
        while self.pump() {
            wake = self.drain();
        }
        let connecting = *self.state.borrow() == State::Connecting;
        let deadlines = [
            connecting.then_some(self.open_by),
            self.queue.front().map(|o| o.deadline),
            self.drain_by,
        ];
        deadlines.into_iter().flatten().fold(wake, Instant::min)
    }

    fn tick(&mut self) {
        let now = Instant::now();
        if quiet(|| self.rtc.handle_input(Input::Timeout(now))).is_err() {
            self.close();
        }
    }

    fn receive(&mut self, (destination, source, bytes, at): Datagram) {
        let Ok(contents) = bytes.as_slice().try_into() else {
            return;
        };
        let receive = Receive {
            proto: Protocol::Udp,
            source,
            destination,
            contents,
        };
        let input = Input::Receive(at, receive);
        if self.drain_by.is_some() || !self.rtc.accepts(&input) {
            return;
        }
        if quiet(|| self.rtc.handle_input(input)).is_err() {
            self.close();
        }
    }

    fn command(&mut self, command: Option<Command>) {
        match command {
            Some(Command::Send(frame, done)) if self.queue.len() < MAX_QUEUED => {
                let deadline = Instant::now() + FRAME_DEADLINE;
                self.queue.push_back(Outgoing {
                    frame,
                    offset: 0,
                    done,
                    deadline,
                });
            }
            Some(Command::Send(_, done)) => {
                let _ = done.send(Err(ChannelError::Timeout));
            }
            Some(Command::Close) | None => self.close(),
        }
    }

    fn check_deadlines(&mut self, now: Instant) {
        let late_open = *self.state.borrow() == State::Connecting && now >= self.open_by;
        let late_frame = self.queue.front().is_some_and(|o| now >= o.deadline);
        if late_frame && let Some(front) = self.queue.pop_front() {
            let _ = front.done.send(Err(ChannelError::Timeout));
        }
        if late_open || late_frame {
            self.close();
        }
    }

    fn drain(&mut self) -> Instant {
        loop {
            if !self.rtc.is_alive() {
                self.close();
                self.done = true;
                return Instant::now();
            }
            match quiet(|| self.rtc.poll_output()) {
                Ok(Output::Timeout(at)) => return at,
                Ok(Output::Transmit(t)) => self.transmit(&t),
                Ok(Output::Event(event)) => self.event(event),
                Err(_) if self.drain_by.is_some() => {
                    self.done = true;
                    return Instant::now();
                }
                Err(_) => self.close(),
            }
        }
    }

    fn transmit(&self, t: &Transmit) {
        if let Some((_, socket)) = self.sockets.iter().find(|(local, _)| *local == t.source) {
            /* expected */
            let _ = socket.try_send_to(&t.contents, t.destination);
        }
    }

    fn event(&mut self, event: Event) {
        match event {
            Event::ChannelOpen(id, _) if id == self.id && self.drain_by.is_none() => {
                if let Some(mut channel) = self.rtc.channel(id) {
                    channel.set_buffered_amount_low_threshold(LOW_WATER);
                }
                self.state.send_replace(State::Open);
            }
            Event::ChannelData(_)
            | Event::ChannelClose(_)
            | Event::Closed
            | Event::IceConnectionStateChange(IceConnectionState::Disconnected) => self.close(),
            _ => {}
        }
    }

    /// Writes chunks while less than `HIGH_WATER` is buffered, like `frames.ts`.
    fn pump(&mut self) -> bool {
        let mut progressed = false;
        while let Some(out) = self.queue.front_mut() {
            let Some(mut channel) = self.rtc.channel(self.id) else {
                break;
            };
            if channel.buffered_amount() >= HIGH_WATER {
                break;
            }
            let end = (out.offset + CHUNK).min(out.frame.len());
            let (binary, piece) = match out.offset < out.frame.len() {
                true => (true, &out.frame[out.offset..end]),
                false => (false, END),
            };
            match quiet(|| channel.write(binary, piece)) {
                Ok(true) if binary => out.offset = end,
                Ok(true) => {
                    if let Some(sent) = self.queue.pop_front() {
                        let _ = sent.done.send(Ok(()));
                    }
                }
                Ok(false) => break,
                Err(_) => {
                    self.close();
                    return false;
                }
            }
            progressed = true;
        }
        progressed
    }

    fn close(&mut self) {
        for out in self.queue.drain(..) {
            let _ = out.done.send(Err(ChannelError::Closed));
        }
        self.state.send_replace(State::Closed);
        if self.drain_by.is_none() {
            self.drain_by = Some(Instant::now() + DRAIN_DEADLINE);
            /* expected */
            let _ = quiet(|| self.rtc.close());
        }
    }
}
