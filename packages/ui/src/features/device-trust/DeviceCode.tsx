/** The numbers two people compare. Both devices work out the same ones, so Cloud can't change either side. */
export function DeviceCode({ code }: { code: string }) {
  const groups = code.match(/\d{1,5}/g) ?? [code];
  return (
    <ol
      aria-label="Code"
      data-testid="device-code"
      className="grid grid-cols-4 justify-items-center gap-x-4 gap-y-1.5 rounded-md border border-border bg-muted px-4 py-3 font-mono text-body tabular-nums select-text"
    >
      {groups.map((group, index) => (
        <li key={index}>{group}</li>
      ))}
    </ol>
  );
}
