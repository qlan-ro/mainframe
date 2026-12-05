import { useState, useCallback } from 'react';
import { View, Pressable } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { ClipboardList } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import type { ControlRequest } from '@qlan-ro/mainframe-types';
import { MV_LIGHT, MV_DARK } from '../../theme/tokens';
import { Btn } from '../ui/btn';
import { CardShell } from './PermissionCard';
import { MarkdownText } from './MarkdownText';

const CLAMP_HEIGHT = 220;
const CLAMP_THRESHOLD = 400;

interface AllowedPrompt {
  tool: string;
  prompt: string;
}

interface PlanApprovalCardProps {
  request: ControlRequest;
  onRespond: (
    behavior: 'allow' | 'deny',
    alwaysAllow?: undefined,
    overrideInput?: undefined,
    message?: string,
    executionMode?: string,
    clearContext?: boolean,
  ) => void;
}

export function PlanApprovalCard({ request, onRespond }: PlanApprovalCardProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [revising, setRevising] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [expanded, setExpanded] = useState(false);

  const plan = request.input.plan as string | undefined;
  const allowedPrompts = request.input.allowedPrompts as AllowedPrompt[] | undefined;
  const canClamp = !!plan && plan.length > CLAMP_THRESHOLD;

  const handleApprove = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onRespond('allow');
  }, [onRespond]);

  const handleReject = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onRespond('deny');
  }, [onRespond]);

  const handleSendFeedback = useCallback(() => {
    if (!feedback.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onRespond('deny', undefined, undefined, feedback.trim());
  }, [feedback, onRespond]);

  return (
    <CardShell
      testID="plan-approval-card"
      icon={<ClipboardList color={t.green} size={15} />}
      iconClassName="bg-mv-green/10"
      title="Plan ready for review"
    >
      <View className="px-4 pb-4 pt-2.5">
        {plan && (
          <View
            className="mb-2 rounded-lg border-hairline border-mv-border bg-mv-content-2 p-3"
            style={expanded || !canClamp ? undefined : { maxHeight: CLAMP_HEIGHT, overflow: 'hidden' }}
          >
            <MarkdownText text={plan} />
          </View>
        )}

        {canClamp && (
          <Pressable testID="plan-approval-card-toggle-expand" onPress={() => setExpanded((v) => !v)} className="mb-3">
            <Text className="text-mv-13 font-semibold text-mv-accent">{expanded ? 'Show less' : 'Show more'}</Text>
          </Pressable>
        )}

        {allowedPrompts && allowedPrompts.length > 0 && (
          <View className="mb-3">
            <Text className="mb-1 text-mv-13 text-mv-text-3">Requested permissions:</Text>
            {allowedPrompts.map((ap, i) => (
              <Text key={i} className="ml-2 text-mv-13 text-mv-text-3">
                {'•'} {ap.prompt}
              </Text>
            ))}
          </View>
        )}

        {revising && (
          <TextInput
            testID="plan-approval-card-feedback-input"
            autoFocus
            multiline
            numberOfLines={3}
            placeholder="What should be changed..."
            placeholderTextColor={t.text3}
            value={feedback}
            onChangeText={setFeedback}
            className="mb-3 rounded-lg border-hairline border-mv-border bg-mv-content-2 px-3 py-2 text-mv-15 text-mv-text"
            style={{ minHeight: 72, textAlignVertical: 'top' }}
          />
        )}

        {revising ? (
          <View className="flex-row justify-end gap-2">
            <Btn
              testID="plan-approval-card-cancel-revise"
              kind="secondary"
              small
              onPress={() => {
                setRevising(false);
                setFeedback('');
              }}
            >
              Cancel
            </Btn>
            <Btn
              testID="plan-approval-card-send-feedback"
              kind="primary"
              small
              disabled={!feedback.trim()}
              onPress={handleSendFeedback}
            >
              Send feedback
            </Btn>
          </View>
        ) : (
          <View className="flex-row gap-2">
            <Btn testID="plan-approval-card-reject" kind="secondary" flex small onPress={handleReject}>
              Reject
            </Btn>
            <Btn testID="plan-approval-card-revise" kind="tinted" flex small onPress={() => setRevising(true)}>
              Revise
            </Btn>
            <Btn testID="plan-approval-card-approve" kind="primary" flex small onPress={handleApprove}>
              Approve
            </Btn>
          </View>
        )}
      </View>
    </CardShell>
  );
}
