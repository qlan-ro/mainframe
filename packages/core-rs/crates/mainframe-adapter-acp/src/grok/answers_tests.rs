use super::*;

#[test]
fn a_reopened_chat_reads_both_of_groks_wordings() {
    let options = json!([{"id":"a","label":"Small"},{"id":"b","label":"Large, or more"}]);
    let asked = json!([
        {"id":"q0","question":"Size?","options":options},
        {"id":"q1","question":"Which?","options":options,"multiSelect":true},
        {"id":"q2","question":"Else?","options":options},
        {"id":"q3","question":"Left out?","options":options},
    ]);
    let by_text = "User has answered your questions: \"Size?\"=\"Small\", \
        \"Which?\"=\"Small, Large, or more, Other\" user notes: Huge, \
        \"Else?\"=\"Other\" user notes: Tiny. Or not. You can now continue with the user's answers in mind.";
    let by_id = "User questions responses:\nQuestion q0: Selected option(s) a\n\
        Question q1: Selected option(s) a, b\nQuestion q2: Tiny. Or not";
    for (told, which) in [
        (by_text, json!(["Small", "Large, or more", "Huge"])),
        (by_id, json!(["Small", "Large, or more"])),
    ] {
        let read: Value = serde_json::from_str(&recorded(&asked, told).unwrap()).unwrap();
        assert_eq!(
            read,
            json!({"answers":{"Size?":["Small"],"Which?":which,"Else?":["Tiny. Or not"]}}),
            "{told}"
        );
    }
    let declined = "User declined to answer the questions. Continue with the task.";
    assert_eq!(recorded(&asked, declined).as_deref(), Some(SKIPPED));
    assert_eq!(recorded(&asked, "Something else"), None);
}
