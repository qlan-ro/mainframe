use super::*;

#[test]
fn parse_diff_stat_summary_deletions_only() {
    assert_eq!(
        parse_diff_stat_summary("2 files changed, 5 deletions(-)"),
        DiffStatSummary {
            changes: 2,
            insertions: 0,
            deletions: 5
        }
    );
}

#[test]
fn parse_diff_stat_summary_up_to_date() {
    assert_eq!(
        parse_diff_stat_summary("Already up to date."),
        DiffStatSummary {
            changes: 0,
            insertions: 0,
            deletions: 0
        }
    );
}

#[test]
fn count_auto_merges_counts_each_line() {
    let output = "Auto-merging src/a.ts\nAuto-merging src/b.ts\nMerge made by the 'ort' strategy.";
    assert_eq!(count_auto_merges(output), 2);
}

#[test]
fn count_auto_merges_zero_for_clean_merge() {
    assert_eq!(
        count_auto_merges("Merge made by the 'ort' strategy.\n f.txt | 1 +"),
        0
    );
}
