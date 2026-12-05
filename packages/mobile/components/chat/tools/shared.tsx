import { View } from 'react-native';
import type { ToolCallResult, ToolResultImage } from '@qlan-ro/mainframe-types';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT, type MVTheme } from '../../../theme/tokens';
import { Spin } from '../../ui/spin';

/** Resolves the active v2 palette; shared by every tool-card so colors track the system scheme. */
export function useToolTheme(): MVTheme {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
}

export function StatusDot({ result, isError }: { result?: unknown; isError?: boolean }) {
  const t = useToolTheme();
  if (result === undefined) {
    return <Spin testID="mf-status-dot-pending" size={11} color={t.amber} />;
  }
  if (isError) return <Dot testID="mf-status-dot-error" tone="red" />;
  return <Dot testID="mf-status-dot-success" tone="green" />;
}

/** Error-only pip for cards that show no dot on success (Task). */
export function ErrorDot({ isError }: { isError?: boolean }) {
  if (!isError) return null;
  return <Dot testID="mf-error-dot" tone="red" />;
}

function Dot({ testID, tone }: { testID: string; tone: 'red' | 'green' }) {
  return (
    <View testID={testID} className={`h-[7px] w-[7px] rounded-full ${tone === 'red' ? 'bg-mv-red' : 'bg-mv-green'}`} />
  );
}

export function shortenPath(p: string): string {
  const parts = p.split('/');
  return parts.length > 2 ? parts.slice(-2).join('/') : p;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}

/** The images a tool call's result carries, if any (`ToolCallResult.images`). */
export function resultImagesOf(result: unknown): ToolResultImage[] | undefined {
  const images = (result as ToolCallResult | undefined)?.images;
  return Array.isArray(images) && images.length > 0 ? images : undefined;
}

export interface ToolCallProps {
  /** The tool call's id — addresses the full-output route when the result is a truncated preview. */
  toolCallId?: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
}
