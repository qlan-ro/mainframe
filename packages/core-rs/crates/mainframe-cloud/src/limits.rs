use crate::access::Access;

pub(crate) fn ticket_limit<'a>(
    access: &Access,
    tickets: impl ExactSizeIterator<Item = (&'a str, &'a str)>,
) -> bool {
    let total = tickets.len();
    let mut person = 0;
    let mut project = 0;
    for (user_id, project_id) in tickets {
        person += usize::from(user_id == access.user_id);
        project += usize::from(project_id == access.project.id);
    }
    person >= 64 || project >= 512 || total >= 16384
}
