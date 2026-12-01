use rustix::process::{Resource, Rlimit, getrlimit, setrlimit};

pub fn raise() -> rustix::io::Result<(Option<u64>, Option<u64>)> {
    let before = getrlimit(Resource::Nofile);
    let soft = target(before.current, before.maximum, platform_ceiling());
    if soft != before.current {
        setrlimit(
            Resource::Nofile,
            Rlimit {
                current: soft,
                maximum: before.maximum,
            },
        )?;
    }
    Ok((before.current, getrlimit(Resource::Nofile).current))
}

fn target(soft: Option<u64>, hard: Option<u64>, ceiling: Option<u64>) -> Option<u64> {
    let target = match (hard, ceiling) {
        (Some(hard), Some(ceiling)) => Some(hard.min(ceiling)),
        (None, Some(ceiling)) => Some(ceiling.min(10_240)),
        (hard, None) => hard,
    };
    match (soft, target) {
        (Some(soft), Some(target)) => Some(soft.max(target)),
        _ => None,
    }
}

#[cfg(target_os = "macos")]
fn platform_ceiling() -> Option<u64> {
    let value = std::process::Command::new("/usr/sbin/sysctl")
        .args(["-n", "kern.maxfilesperproc"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8_lossy(&output.stdout).trim().parse().ok());
    Some(value.unwrap_or(10_240))
}

#[cfg(not(target_os = "macos"))]
fn platform_ceiling() -> Option<u64> {
    None
}

#[cfg(test)]
mod tests {
    use super::target;

    #[test]
    fn computes_the_highest_supported_soft_limit_without_lowering_it() {
        assert_eq!(target(Some(256), Some(512), Some(1024)), Some(512));
        assert_eq!(target(Some(256), Some(2048), Some(1024)), Some(1024));
        assert_eq!(target(Some(256), None, Some(138_240)), Some(10_240));
        assert_eq!(target(Some(256), None, Some(4096)), Some(4096));
        assert_eq!(target(Some(256), Some(1_048_576), None), Some(1_048_576));
        assert_eq!(target(Some(256), None, None), None);
        assert_eq!(target(Some(20_000), None, Some(138_240)), Some(20_000));
        assert_eq!(target(None, None, Some(138_240)), None);
    }
}
