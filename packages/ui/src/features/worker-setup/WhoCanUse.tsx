import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { EditDraft, SetupDraft } from './draft';
import type { Owned } from './owned-projects';

const ME = 'me';

/** Only this person, or one Cloud project they own. */
export function WhoCanUse({ draft, edit, owned }: { draft: SetupDraft; edit: EditDraft; owned?: Owned }) {
  const projects = owned?.projects ?? [];
  const repeated = (name: string) => projects.filter((p) => p.name === name).length > 1;
  const value = draft.access === 'personal' ? ME : draft.membershipId;
  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor="worker-setup-who">Who can use it</Label>
      <Select
        value={value}
        onValueChange={(who) =>
          edit(who === ME ? { access: 'personal', membershipId: '' } : { access: 'project', membershipId: who })
        }
      >
        <SelectTrigger size="sm" id="worker-setup-who" className="w-full min-w-0" data-testid="worker-setup-who">
          <SelectValue placeholder="Choose…" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ME} data-testid="worker-setup-personal">
            Only me
          </SelectItem>
          {projects.map((p) => (
            <SelectItem
              key={p.id}
              value={p.membershipId}
              description={repeated(p.name) ? p.id : undefined}
              data-testid={`worker-setup-project-${p.id}`}
            >
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
