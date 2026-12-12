//! Tests for the pure PR parser in `mainframe-adapter-api::pr_detection`.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_adapter_api::pr_detection::*;

#[test]
fn pr_url_regex_does_not_match_non_pr_github_url() {
    assert!(parse_pr_url("https://github.com/owner/repo/issues/123").is_none());
    assert!(parse_pr_url("https://github.com/owner/repo").is_none());
    assert!(parse_pr_url("https://example.com/pull/123").is_none());
}

#[test]
fn azure_pr_url_regex_does_not_match_other_azure_urls() {
    assert!(
        parse_azure_pr_url("https://dev.azure.com/myorg/myproject/_git/myrepo/commit/abc")
            .is_none()
    );
    assert!(parse_azure_pr_url("https://dev.azure.com/myorg").is_none());
}

#[test]
fn parse_pr_url_extracts_first_when_multiple() {
    let result =
        parse_pr_url("https://github.com/org/alpha/pull/1 and https://github.com/org/beta/pull/2")
            .unwrap();
    assert_eq!(result.repo, "alpha");
    assert_eq!(result.number, 1);
}

#[test]
fn gitlab_mr_url_regex_does_not_match_other_gitlab_urls() {
    assert!(parse_gitlab_mr_url("https://gitlab.com/mygroup/myrepo/-/issues/1").is_none());
    assert!(parse_gitlab_mr_url("https://gitlab.com/mygroup").is_none());
}

#[test]
fn is_pr_mutation_command_matches_gh_mutations() {
    assert!(is_pr_mutation_command("gh pr edit 42 --title \"new\""));
    assert!(is_pr_mutation_command("gh pr ready 42"));
    assert!(is_pr_mutation_command("gh pr merge 42 --squash"));
    assert!(is_pr_mutation_command("gh pr close 42"));
    assert!(is_pr_mutation_command("gh pr reopen 42"));
    assert!(is_pr_mutation_command("gh pr comment 42 --body \"hi\""));
    assert!(is_pr_mutation_command("gh pr review 42 --approve"));
}

#[test]
fn is_pr_mutation_command_matches_glab_mutations() {
    assert!(is_pr_mutation_command("glab mr update 7 --title \"new\""));
    assert!(is_pr_mutation_command("glab mr merge 7"));
    assert!(is_pr_mutation_command("glab mr close 7"));
    assert!(is_pr_mutation_command("glab mr reopen 7"));
    assert!(is_pr_mutation_command("glab mr note 7 --message \"hi\""));
}

#[test]
fn is_pr_mutation_command_matches_az_repos_pr_update() {
    assert!(is_pr_mutation_command(
        "az repos pr update --id 5 --status completed"
    ));
}

#[test]
fn is_pr_mutation_command_does_not_match_read_only_or_create() {
    assert!(!is_pr_mutation_command("gh pr view 42"));
    assert!(!is_pr_mutation_command("gh pr list"));
    assert!(!is_pr_mutation_command("gh pr create --title \"x\""));
    assert!(!is_pr_mutation_command("gh pr checkout 42"));
    assert!(!is_pr_mutation_command("gh pr diff 42"));
    assert!(!is_pr_mutation_command("gh pr status"));
    assert!(!is_pr_mutation_command("glab mr list"));
    assert!(!is_pr_mutation_command("glab mr view 7"));
    assert!(!is_pr_mutation_command("glab mr create"));
    assert!(!is_pr_mutation_command("git push"));
    // word-boundary match; acceptable — rare false positive
    assert!(is_pr_mutation_command("echo gh pr edit 42"));
}

#[test]
fn parse_pr_identifier_from_args_github_url() {
    assert_eq!(
        parse_pr_identifier_from_args(
            "gh pr edit https://github.com/org/repo/pull/42 --add-label bug"
        ),
        Some(DetectedPrCore {
            url: "https://github.com/org/repo/pull/42".to_string(),
            owner: "org".to_string(),
            repo: "repo".to_string(),
            number: 42,
        })
    );
}

#[test]
fn parse_pr_identifier_from_args_gitlab_url() {
    assert_eq!(
        parse_pr_identifier_from_args(
            "glab mr update https://gitlab.com/org/repo/-/merge_requests/7"
        ),
        Some(DetectedPrCore {
            url: "https://gitlab.com/org/repo/-/merge_requests/7".to_string(),
            owner: "org".to_string(),
            repo: "repo".to_string(),
            number: 7,
        })
    );
}

#[test]
fn parse_pr_identifier_from_args_azure_url() {
    assert_eq!(
        parse_pr_identifier_from_args(
            "az repos pr update https://dev.azure.com/myorg/myproject/_git/myrepo/pullrequest/5"
        ),
        Some(DetectedPrCore {
            url: "https://dev.azure.com/myorg/myproject/_git/myrepo/pullrequest/5".to_string(),
            owner: "myorg".to_string(),
            repo: "myrepo".to_string(),
            number: 5,
        })
    );
}

#[test]
fn parse_pr_identifier_from_args_returns_none_without_identifier() {
    assert!(parse_pr_identifier_from_args("gh pr edit 42 --title x").is_none());
    assert!(parse_pr_identifier_from_args("gh pr edit").is_none());
    assert!(parse_pr_identifier_from_args("az repos pr update --id 5").is_none());
}

#[test]
fn parse_pr_identifier_from_args_rejects_compact_for_non_gh() {
    assert!(parse_pr_identifier_from_args("glab mr update org/repo#42").is_none());
}
