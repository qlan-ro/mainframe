import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { ActionError, Choice } from './Fields';
import { useAction } from './requests';
import type { VersionProps } from './VersionComments';

export function LinkedIssues({ snapshot, api, issues, onChanged }: VersionProps) {
  const [selected, setSelected] = useState('');
  const action = useAction();
  const { issueIds, version } = snapshot;
  const options = issues.filter((issue) => !issueIds.includes(issue.id));
  const issueId = options.some((issue) => issue.id === selected) ? selected : '';
  if (!issueIds.length && !options.length) return null;
  function link() {
    void action.run(async () => {
      await api.link(version, issueId);
      setSelected('');
      onChanged();
    });
  }
  return (
    <section aria-label="Linked issues">
      <SectionHeader className="px-0">Linked issues</SectionHeader>
      <ul className="divide-y divide-border">
        {issueIds.map((id) => (
          <li className="py-2 wrap-anywhere" key={id}>
            {issues.find((issue) => issue.id === id)?.title ?? 'Unavailable issue'}
          </li>
        ))}
      </ul>
      {!!options.length && (
        <div className="flex items-center gap-2 pt-1">
          <Choice
            aria-label="Issue"
            className="flex-1"
            data-testid="published-issue"
            value={issueId}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Select an issue</option>
            {options.map((issue) => (
              <option key={issue.id} value={issue.id}>
                {issue.title}
              </option>
            ))}
          </Choice>
          <Button
            size="sm"
            variant="outline"
            data-testid="published-link-issue"
            disabled={action.busy || !issueId}
            onClick={link}
          >
            Link issue
          </Button>
        </div>
      )}
      <ActionError error={action.error} />
    </section>
  );
}
