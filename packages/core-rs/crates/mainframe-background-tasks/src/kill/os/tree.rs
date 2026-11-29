use super::TreeKillError;

/// Signal every pid in `pids` (parent first), continuing past failures so one
/// EPERM never leaves the rest of the tree unsignalled; a pid already gone
/// (ESRCH) is not a failure. Only after every pid was tried does it report
/// the ones that failed, and whether the root (`pids[0]`) was among them, so
/// a caller can tell a surviving root from an unsignalled descendant.
pub(in crate::kill) fn signal_each(
    pids: &[u32],
    mut send: impl FnMut(u32) -> std::io::Result<()>,
) -> Result<(), TreeKillError> {
    let mut root_failed = false;
    let failures: Vec<String> = pids
        .iter()
        .enumerate()
        .filter_map(|(index, &pid)| match send(pid) {
            Ok(()) => None,
            Err(error) => {
                tracing::warn!(pid, %error, "tree kill signal failed");
                root_failed |= index == 0;
                Some(format!("pid {pid}: {error}"))
            }
        })
        .collect();
    if failures.is_empty() {
        Ok(())
    } else {
        Err(TreeKillError {
            root_failed,
            detail: failures.join("; "),
        })
    }
}
