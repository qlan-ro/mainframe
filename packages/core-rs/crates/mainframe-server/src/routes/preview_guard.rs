//! Keeps an interactive preview self-contained, together with its content policy.

const GUARD: &str = include_str!("preview_guard.js");
const SLOT: &str = "/*__GUARD__*/";

/// Gives a preview's host page the functions that prepare the page it embeds.
pub(super) fn host(template: &str) -> String {
    template.replacen(SLOT, GUARD, 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_host_page_carries_the_guard_intact() {
        for template in [
            include_str!("bundle_previews/host.html"),
            include_str!("html_previews/host.html"),
            include_str!("workspace_html/host.html"),
        ] {
            let page = host(template);
            assert!(page.contains(GUARD));
            assert!(!page.contains(SLOT));
            assert_eq!(page.matches("</script>").count(), 1);
        }
    }
}
