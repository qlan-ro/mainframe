import { useState, type ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { ShieldAlert, ChevronDown, ChevronUp } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import type { ControlRequest, ControlUpdate, PermissionOption } from '@qlan-ro/mainframe-types';
import { MV_LIGHT, MV_DARK, MV_ADAPTERS } from '../../theme/tokens';
import { useAdaptersStore } from '../../store/adapters';
import { Btn, type BtnKind } from '../ui/btn';

interface CardShellProps {
  icon: ReactNode;
  iconClassName: string;
  title: string;
  right?: ReactNode;
  children: ReactNode;
  testID?: string;
}

/** Shared white-card shell for permission/plan/question interaction cards (v2 artboard VCardShell). */
export function CardShell({ icon, iconClassName, title, right, children, testID = 'card-shell' }: CardShellProps) {
  return (
    <View
      testID={testID}
      className="mx-3 my-2 overflow-hidden rounded-[15px] border-hairline border-mv-border bg-mv-content"
    >
      <View className="flex-row items-center gap-2.5 px-4 pt-3">
        <View className={`h-[30px] w-[30px] items-center justify-center rounded-[9px] ${iconClassName}`}>{icon}</View>
        <Text className="flex-1 text-mv-15 font-bold text-mv-text" style={{ letterSpacing: -0.1 }} numberOfLines={1}>
          {title}
        </Text>
        {right}
      </View>
      {children}
    </View>
  );
}

interface PermissionCardProps {
  request: ControlRequest;
  onRespond: (
    behavior: 'allow' | 'deny',
    alwaysAllow?: ControlUpdate[],
    overrideInput?: Record<string, unknown>,
  ) => void;
  /** The daemon's offered option list; rendered verbatim when present, styled by `kind` only. */
  options?: PermissionOption[];
  onSelectOption?: (option: PermissionOption) => void;
  adapterId?: string;
  projectDir?: string;
}

/** Styling follows the option's kind, never its id or label; an unknown kind renders neutrally. */
function btnKindFor(kind: string): BtnKind {
  if (kind === 'allow_once') return 'primary';
  if (kind === 'allow_always') return 'tinted';
  return 'secondary';
}

const KIND_TEST_IDS: Record<string, string> = {
  allow_once: 'permission-card-allow',
  allow_always: 'permission-card-always',
  reject_once: 'permission-card-deny',
};

function OfferedOptions({
  options,
  onSelect,
}: {
  options: PermissionOption[];
  onSelect: (o: PermissionOption) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((option) => (
        <Btn
          key={option.optionId}
          testID={KIND_TEST_IDS[option.kind] ?? `permission-card-option-${option.optionId}`}
          kind={btnKindFor(option.kind)}
          flex
          small
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onSelect(option);
          }}
        >
          {option.name}
        </Btn>
      ))}
    </View>
  );
}

export function PermissionCard({
  request,
  onRespond,
  options,
  onSelectOption,
  adapterId,
  projectDir,
}: PermissionCardProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [expanded, setExpanded] = useState(false);
  const adapters = useAdaptersStore((s) => s.adapters);
  const adapterName =
    adapters.find((a) => a.id === adapterId)?.name ??
    (adapterId ? MV_ADAPTERS[adapterId]?.label : undefined) ??
    'Agent';
  const toolDisplay = request.toolName ?? 'unknown tool';
  const hasSuggestions = request.suggestions && request.suggestions.length > 0;
  const inputEntries = request.input ? Object.entries(request.input) : [];
  const command = typeof request.input?.command === 'string' ? (request.input.command as string) : undefined;

  const respond = (behavior: 'allow' | 'deny', alwaysAllow?: ControlUpdate[]) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onRespond(behavior, alwaysAllow);
  };

  return (
    <CardShell
      testID="permission-card"
      icon={<ShieldAlert color={t.amber} size={15} />}
      iconClassName="bg-mv-amber/10"
      title="Permission required"
    >
      <View className="px-4 pb-4 pt-2.5">
        <Text testID="permission-card-lede" className="mb-2.5 text-mv-13 text-mv-text-2">
          {adapterName} wants to run a command
          {projectDir ? (
            <>
              {' in '}
              <Text className="font-mono text-mv-text">{projectDir}</Text>
            </>
          ) : null}
        </Text>

        <View className="mb-3 rounded-lg bg-mv-term-bg px-3 py-2.5">
          <Text className="font-mono text-mv-12 text-mv-term-fg">{command ?? toolDisplay}</Text>
        </View>

        {inputEntries.length > 0 && (
          <Pressable
            testID="permission-card-toggle-details"
            onPress={() => setExpanded((v) => !v)}
            className="mb-2 flex-row items-center gap-1"
          >
            <Text className="text-mv-13 text-mv-text-3">{expanded ? 'Hide details' : 'Show details'}</Text>
            {expanded ? <ChevronUp color={t.text3} size={12} /> : <ChevronDown color={t.text3} size={12} />}
          </Pressable>
        )}

        {expanded && (
          <View className="mb-3 rounded-lg bg-mv-content-2 p-2.5">
            {inputEntries.map(([key, value]) => (
              <Text key={key} className="font-mono text-mv-12 text-mv-text-2" numberOfLines={4}>
                {key}: {typeof value === 'string' ? value : JSON.stringify(value)}
              </Text>
            ))}
          </View>
        )}

        {options && options.length > 0 && onSelectOption ? (
          <OfferedOptions options={options} onSelect={onSelectOption} />
        ) : (
          <View className="flex-row gap-2">
            <Btn testID="permission-card-deny" kind="secondary" flex small onPress={() => respond('deny')}>
              Deny
            </Btn>
            {hasSuggestions && (
              <Btn
                testID="permission-card-always"
                kind="tinted"
                flex
                small
                onPress={() => respond('allow', request.suggestions)}
              >
                Always
              </Btn>
            )}
            <Btn testID="permission-card-allow" kind="primary" flex small onPress={() => respond('allow')}>
              Allow
            </Btn>
          </View>
        )}
      </View>
    </CardShell>
  );
}
