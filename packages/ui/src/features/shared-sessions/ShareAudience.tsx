import { AlertTriangleIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export type AudienceMode = '' | 'project' | 'selected';

export function VisibilityNotice({ count }: { count: number }) {
  return (
    <div className="flex gap-2.5 rounded-md border border-warning-border bg-warning-surface p-3 text-sm">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-medium text-foreground">Viewers see this entire branch and future replies</p>
        <p className="text-muted-foreground">
          That includes all {count} {count === 1 ? 'message' : 'messages'} below—user prompts, assistant replies, and
          tool output—plus new replies as they arrive while this worker is online. Viewers cannot send, approve, or
          stop, and they can keep a private fork even after you stop sharing.
        </p>
      </div>
    </div>
  );
}

interface MemberPickerProps {
  members: readonly CloudMember[];
  selectedIds: readonly string[];
  disabled: boolean;
  onToggleMember: (id: string) => void;
}

function MemberPicker({ members, selectedIds, disabled, onToggleMember }: MemberPickerProps) {
  return (
    <div className="space-y-1.5 rounded-md border border-border p-2.5" data-testid="share-member-list">
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="share-no-members">
          No other project members yet.
        </p>
      ) : (
        members.map((member) => (
          <Label
            key={member.membershipId}
            className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 font-normal hover:bg-muted/50"
          >
            <Checkbox
              checked={selectedIds.includes(member.membershipId)}
              disabled={disabled}
              data-testid={`share-member-${member.membershipId}`}
              onCheckedChange={() => onToggleMember(member.membershipId)}
            />
            <span className="min-w-0 flex-1 truncate">{member.name}</span>
            <span className="shrink-0 text-meta text-muted-foreground">{member.email}</span>
          </Label>
        ))
      )}
    </div>
  );
}

export interface AudienceSectionProps {
  mode: AudienceMode;
  members: readonly CloudMember[];
  selectedIds: readonly string[];
  disabled: boolean;
  onModeChange: (mode: AudienceMode) => void;
  onToggleMember: (id: string) => void;
}

export function AudienceSection({
  mode,
  members,
  selectedIds,
  disabled,
  onModeChange,
  onToggleMember,
}: AudienceSectionProps) {
  return (
    <fieldset className="space-y-2.5" disabled={disabled}>
      <legend className="text-sm font-medium text-foreground">Share with</legend>
      <RadioGroup
        value={mode}
        onValueChange={(value) => onModeChange(value as AudienceMode)}
        data-testid="share-audience-group"
        className="gap-2"
      >
        <Label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border p-2.5 font-normal">
          <RadioGroupItem value="project" id="share-audience-project" data-testid="share-audience-project" />
          <span className="min-w-0 space-y-0.5">
            <span className="block font-medium text-foreground">Whole project</span>
            <span className="block text-meta text-muted-foreground">
              Every project member, including people who join later.
            </span>
          </span>
        </Label>
        <Label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border p-2.5 font-normal">
          <RadioGroupItem value="selected" id="share-audience-selected" data-testid="share-audience-selected" />
          <span className="min-w-0 space-y-0.5">
            <span className="block font-medium text-foreground">Selected members</span>
            <span className="block text-meta text-muted-foreground">Only the people you choose below.</span>
          </span>
        </Label>
      </RadioGroup>

      {mode === 'selected' && (
        <MemberPicker members={members} selectedIds={selectedIds} disabled={disabled} onToggleMember={onToggleMember} />
      )}
    </fieldset>
  );
}
