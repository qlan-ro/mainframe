'use client';

import {
  movedLabel,
  providerSwitchLabel,
  type MovedFrom,
  type ProviderSwitchMarker as Marker_,
} from '@qlan-ro/mainframe-types';
import { Checkpoint } from './Checkpoint';
import { Hint } from '@/components/ui/hint';
import { ArrowRightLeft, Repeat } from 'lucide-react';
import { useKnownLabel } from '@/features/session-moves/worker-identity';
import { useAdapters } from '@/store/adapters';

const tokenFormat = new Intl.NumberFormat('en-US');

/** The hint's lines: target model, the previous segment's totals, and why a
 *  returning provider started fresh, when it did. */
export function providerSwitchHint(marker: Marker_, modelLabel: string | null): string[] {
  const lines = [modelLabel ? `${marker.toAdapterName} · ${modelLabel}` : marker.toAdapterName];
  const prev = marker.previous;
  const turns = prev.turnCount === 1 ? '1 turn' : `${prev.turnCount} turns`;
  lines.push(`${marker.fromAdapterName}: ${turns} · ${tokenFormat.format(prev.totalTokensInput)} tokens in`);
  if (marker.handoff?.fellBackToFresh) {
    lines.push(`${marker.toAdapterName}'s earlier session was too full to catch up, so a new one started.`);
  }
  return lines;
}

const joined = (things: string[]) =>
  [things.slice(0, -1).join(', '), ...things.slice(-1)].filter(Boolean).join(' and ');

function moreThan(names: string[], total: number): string[] {
  const more = total - names.length;
  return more ? [...names, `${more} more file${more === 1 ? '' : 's'}`] : names;
}

/** "2 commits, cart.ts and 4 more files", or nothing when only the conversation moved. */
function cameAlong({ commits, files, fileCount }: MovedFrom): string {
  return joined([...(commits ? [`${commits} commit${commits === 1 ? '' : 's'}`] : []), ...moreThan(files, fileCount)]);
}

/** Opens the part of a chat that runs here, after what was copied from another worker or person. */
function MovedNote({ moved, segmentId }: { moved: MovedFrom; segmentId: string }) {
  const worker = useKnownLabel(moved.worker ?? '');
  const brought = cameAlong(moved);
  const { leftOut = [] } = moved;
  const about = [
    brought && `${brought} came along.`,
    leftOut.length > 0 && `${joined(moreThan(leftOut.slice(0, 3), leftOut.length))} stayed there.`,
    moved.branch && `The branch here is ${moved.branch}.`,
    moved.person && 'Later edits to the original stay separate.',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div data-testid={`chat-moved-note-${segmentId}`} className="flex flex-col gap-1">
      <Checkpoint
        className="mf-tr-divider select-none"
        iconClassName="size-3"
        icon={<ArrowRightLeft className="size-3" strokeWidth={1.5} />}
      >
        {movedLabel(moved, worker)}
      </Checkpoint>
      {about && <p className="text-center text-xs text-balance break-words text-muted-foreground">{about}</p>}
    </div>
  );
}

export function ProviderSwitchMarker({ marker }: { marker: Marker_ }) {
  if (marker.moved) return <MovedNote moved={marker.moved} segmentId={marker.segmentId} />;
  return <SwitchedTo marker={marker} />;
}

function SwitchedTo({ marker }: { marker: Marker_ }) {
  const adapters = useAdapters();
  const modelLabel =
    marker.toModel == null
      ? null
      : (adapters.find((a) => a.id === marker.toAdapterId)?.models.find((m) => m.id === marker.toModel)?.label ??
        marker.toModel);
  const hint = providerSwitchHint(marker, modelLabel);
  return (
    <Hint
      side="top"
      label={
        <span className="flex flex-col gap-0.5">
          {hint.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      }
    >
      <Checkpoint
        data-testid={`chat-provider-switch-marker-${marker.segmentId}`}
        className="mf-tr-divider select-none"
        iconClassName="size-3"
        icon={
          <Repeat data-testid={`chat-provider-switch-logo-${marker.segmentId}`} className="size-3" strokeWidth={1.5} />
        }
      >
        {providerSwitchLabel(marker)}
      </Checkpoint>
    </Hint>
  );
}
