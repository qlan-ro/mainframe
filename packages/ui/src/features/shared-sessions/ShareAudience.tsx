import type { ReactNode } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';
import { FadeLabel } from '@/components/ui/fade-label';

export type AudienceMode = '' | 'project' | 'selected';

interface MemberPickerProps {
  members: readonly CloudMember[];
  selectedIds: readonly string[];
  disabled: boolean;
  /** Said when there is nobody to choose. */
  empty: string;
  onToggle: (id: string) => void;
}

function MemberPicker({ members, selectedIds, disabled, empty, onToggle }: MemberPickerProps) {
  if (members.length === 0)
    return (
      <p className="pl-6.5 text-meta text-muted-foreground" data-testid="share-no-members">
        {empty}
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
            checked={selectedIds.includes(member.membershipId)}
            disabled={disabled}
            data-testid={`share-member-${member.membershipId}`}
            onCheckedChange={() => onToggle(member.membershipId)}
          />
          <FadeLabel>{member.name}</FadeLabel>
        </Label>
      ))}
    </div>
  );
}

interface ChoiceText {
  title: string;
  detail: ReactNode;
}

type ChoiceProps = ChoiceText & { value: string; testId: string; disabled?: boolean };

export function AudienceChoice({ value, title, detail, testId, disabled }: ChoiceProps) {
  return (
    <Label
      className={cn(
        'flex items-start gap-2.5 font-normal',
        disabled ? 'cursor-default text-muted-foreground' : 'cursor-pointer',
      )}
    >
      <RadioGroupItem value={value} disabled={disabled} data-testid={`${testId}-${value}`} />
      <span className="min-w-0 space-y-0.5">
        <span className="block font-medium">{title}</span>
        <span className="block text-meta text-muted-foreground">{detail}</span>
      </span>
    </Label>
  );
}

export interface AudienceSectionProps extends MemberPickerProps {
  label: string;
  testId: string;
  project: ChoiceText;
  selected: ChoiceText;
  mode: AudienceMode;
  onModeChange: (mode: AudienceMode) => void;
}

/** Everyone, or the members the owner picks. */
export function AudienceSection(props: AudienceSectionProps) {
  const { label, testId, project, selected, mode, onModeChange, ...picker } = props;
  return (
    <fieldset className="min-w-0 space-y-3" disabled={picker.disabled}>
      <legend className="sr-only">{label}</legend>
      <RadioGroup value={mode} onValueChange={(value) => onModeChange(value as AudienceMode)} aria-label={label}>
        <AudienceChoice value="project" testId={testId} {...project} />
        <AudienceChoice value="selected" testId={testId} {...selected} />
      </RadioGroup>
      {mode === 'selected' && <MemberPicker {...picker} />}
    </fieldset>
  );
}
