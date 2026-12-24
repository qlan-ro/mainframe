use std::io::Write;
use std::sync::mpsc::{channel, Sender};

/// Starts the thread that owns a PTY's writer and returns the queue it writes.
///
/// A write blocks for as long as the program reads no input, so it can't run on
/// a caller's thread or under the session lock. The thread ends when the queue's
/// sender is dropped or the PTY is gone.
pub fn spawn_writer(mut writer: Box<dyn Write + Send>, id: String) -> Sender<String> {
    let (queue, input) = channel::<String>();
    std::thread::spawn(move || {
        for data in input {
            if let Err(error) = writer.write_all(data.as_bytes()).and_then(|()| writer.flush()) {
                tracing::debug!(%error, terminal = id, "terminal takes no more input");
                return;
            }
        }
    });
    queue
}
