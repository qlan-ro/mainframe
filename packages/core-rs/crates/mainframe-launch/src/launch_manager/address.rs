//! Finds the local address a script prints once its page is up.

/// Longer than any address with the colour codes a server puts in it.
const KEEP: usize = 1024;

const HOSTS: [&str; 5] = ["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "[::]"];

/// Reads a run's output until the first address. Chunks can cut one in half.
#[derive(Default)]
pub(super) struct AddressWatch {
    recent: String,
    done: bool,
}

impl AddressWatch {
    pub(super) fn port_in(&mut self, chunk: &str) -> Option<u16> {
        if self.done {
            return None;
        }
        self.recent.push_str(chunk);
        let port = local_port(&without_colour(&self.recent));
        self.done = port.is_some();
        let excess = self.recent.len().saturating_sub(KEEP);
        let cut = self.recent.ceil_char_boundary(excess);
        self.recent.drain(..cut);
        port
    }
}

/// The port of the first whole `http://<this computer>:<port>` in `text`. One
/// at the very end may still be missing digits.
fn local_port(text: &str) -> Option<u16> {
    text.split("http://").skip(1).find_map(|rest| {
        let host = HOSTS.iter().find(|host| rest.starts_with(**host))?;
        let port = rest[host.len()..].strip_prefix(':')?;
        let end = port.find(|c: char| !c.is_ascii_digit())?;
        port[..end].parse().ok().filter(|port| *port > 0)
    })
}

/// Drops `ESC [ … letter`, which servers also put inside the address.
fn without_colour(text: &str) -> String {
    let mut parts = text.split("\u{1b}[");
    let mut plain = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        let end = part.find(|c: char| c.is_ascii_alphabetic());
        plain.push_str(end.map_or("", |end| &part[end + 1..]));
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_local_address_is_found_once_however_it_is_printed() {
        let vite = "  \u{1b}[32m➜\u{1b}[39m  Local:   \u{1b}[36mhttp://localhost:\u{1b}[1m5173\u{1b}[22m/\u{1b}[39m\n";
        for (case, chunks, port) in [
            (
                "coloured",
                vec![vite, "http://localhost:9999/\n"],
                Some(5173),
            ),
            (
                "cut in half",
                vec!["ready on http://127.0.0", ".1:30", "00\n"],
                Some(3000),
            ),
            ("every interface", vec!["http://0.0.0.0:8080 "], Some(8080)),
            ("a debugger", vec!["ws://127.0.0.1:9229/x\n"], None),
            ("another computer", vec!["http://api.example:80/\n"], None),
            (
                "after a long build",
                vec![&"é".repeat(4000), "http://[::1]:4321\n"],
                Some(4321),
            ),
        ] {
            let mut watch = AddressWatch::default();
            let found: Vec<u16> = chunks.iter().filter_map(|c| watch.port_in(c)).collect();
            assert_eq!(found, Vec::from_iter(port), "{case}");
        }
    }
}
