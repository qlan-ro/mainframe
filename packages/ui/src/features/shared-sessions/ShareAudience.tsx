import type { ReactNode } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export type AudienceMode = '' | 'project' | 'selected';

interface MemberPickerProps {
  members: readonly CloudMember[];
  selected: readonly string[];
  disabled: boolean;
  onToggle: (id: string) => void;
}

function MemberPicker({ members, selected, disabled, onToggle }: MemberPickerProps) {
  if (members.length === 0)
    return (
      <p className="pl-6.5 text-meta text-muted-foreground" data-testid="share-no-members">
        Nobody else is in this project yet.
      </p>
    );
  return (
    <div
      role="group"
      aria-label="Members"
      className="max-h-52 min-h-0 overflow-auto pl-4.5"
      data-testid="share-member-list"
    >
      {members.map((member) => (
        <Label
          key={member.membershipId}
          className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 font-normal hover:bg-muted/50"
        >
          <Checkbox
            checked={selected.includes(member.membershipId)}
            disabled={disabled}
            data-testid={`share-member-${member.membershipId}`}
            onCheckedChange={() => onToggle(member.membershipId)}
          />
          <span className="min-w-0 truncate">{member.name}</span>
        </Label>
      ))}
    </div>
  );
}

function Choice({ value, title, detail }: { value: AudienceMode; title: string; detail: ReactNode }) {
  return (
    <Label className="flex cursor-pointer items-start gap-2.5 font-normal">
      <RadioGroupItem value={value} data-testid={`share-audience-${value}`} />
      <span className="min-w-0 space-y-0.5">
        <span className="block font-medium">{title}</span>
        <span className="block text-meta text-muted-foreground">{detail}</span>
      </span>
    </Label>
  );
}

export interface AudienceSectionProps extends MemberPickerProps {
  mode: AudienceMode;
  onModeChange: (mode: AudienceMode) => void;
}

export function AudienceSection({ mode, onModeChange, ...picker }: AudienceSectionProps) {
  return (
    <fieldset className="min-w-0 space-y-3" disabled={picker.disabled}>
      <legend className="sr-only">Who can read this session</legend>
      <RadioGroup
        value={mode}
        onValueChange={(value) => onModeChange(value as AudienceMode)}
        aria-label="Who can read this session"
      >
        <Choice value="project" title="Whole project" detail="Every member, including people who join later." />
        <Choice value="selected" title="Selected members" detail="Only the people you choose." />
      </RadioGroup>
      {mode === 'selected' && <MemberPicker {...picker} />}
    </fieldset>
  );
}
