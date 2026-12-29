import { REGEXP_ONLY_DIGITS_AND_CHARS } from 'input-otp';
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp';

interface Props {
  id: string;
  code: string;
  invalid?: boolean;
  disabled: boolean;
  onChange: (code: string) => void;
}

const HALVES = [
  [0, 1, 2],
  [3, 4, 5],
];

/** The six characters a worker shows, across the width of the form. */
export function PairingCodeInput({ id, code, invalid, disabled, onChange }: Props) {
  const [first, second] = HALVES.map((slots) => (
    <InputOTPGroup key={slots[0]} className="min-w-0 flex-1">
      {slots.map((index) => (
        <InputOTPSlot
          key={index}
          index={index}
          aria-invalid={invalid}
          className="h-14 min-w-0 flex-1 font-mono text-lg font-semibold"
        />
      ))}
    </InputOTPGroup>
  ));
  return (
    <InputOTP
      id={id}
      data-testid="daemon-pair-code"
      containerClassName="gap-3"
      maxLength={6}
      value={code}
      onChange={(value) => onChange(value.toUpperCase())}
      pattern={REGEXP_ONLY_DIGITS_AND_CHARS}
      disabled={disabled}
      autoFocus
    >
      {first}
      <InputOTPSeparator className="text-muted-foreground" />
      {second}
    </InputOTP>
  );
}
