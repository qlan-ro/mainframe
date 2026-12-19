import { Button } from '@/components/ui/button';

export interface Assignment {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  status: string;
}

export function AssignmentLink({
  assignment,
  open,
  testId,
}: {
  assignment: Assignment;
  open: (id: string) => void;
  testId: string;
}) {
  return (
    <Button
      variant="link"
      size="xs"
      className="h-auto max-w-full px-0 text-left text-sm whitespace-normal wrap-anywhere"
      onClick={() => open(assignment.id)}
      data-testid={testId}
    >
      {assignment.title}
    </Button>
  );
}

export function AssignedList({
  assignments,
  added,
  openAssignment,
  add,
}: {
  assignments: readonly Assignment[];
  added: ReadonlySet<string>;
  openAssignment: (id: string) => void;
  add: (id: string) => void;
}) {
  return (
    <section aria-label="Assigned to me" className="mt-6 border-t border-border pt-4">
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-title font-semibold">Assigned to me</h2>
        <span className="text-meta text-muted-foreground">Across projects</span>
      </header>
      {assignments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No assignments across your projects.</p>
      ) : (
        <ul>
          {assignments.map((assignment) => (
            <AssignedRow
              key={assignment.id}
              assignment={assignment}
              added={added.has(assignment.id)}
              openAssignment={openAssignment}
              add={() => add(assignment.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function AssignedRow({
  assignment,
  added,
  openAssignment,
  add,
}: {
  assignment: Assignment;
  added: boolean;
  openAssignment: (id: string) => void;
  add: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2">
      <div className="min-w-32 flex-1">
        <AssignmentLink
          assignment={assignment}
          open={openAssignment}
          testId={`my-work-assignment-${assignment.id}-open`}
        />
        <p className="text-meta wrap-anywhere text-muted-foreground">
          {assignment.projectName} · {assignment.status}
        </p>
      </div>
      {added ? (
        <span className="text-meta text-muted-foreground">On Today</span>
      ) : (
        <Button size="xs" variant="outline" onClick={add} data-testid={`my-work-assignment-${assignment.id}-add`}>
          Add to Today
        </Button>
      )}
    </li>
  );
}
