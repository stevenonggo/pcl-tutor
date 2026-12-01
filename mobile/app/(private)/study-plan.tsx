import { useState } from 'react';
import {
  Modal,
  Pressable,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { LabeledInput } from '@/components/LabeledInput';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SubjectDropdown } from '@/components/SubjectDropdown';
import { Card, Screen, ScreenHeader, SectionHeading } from '@/components/ui';
import { ApiError, generateStudyPlan } from '@/lib/api';
import { loadAiConfig } from '@/lib/aiConfig';
import type { StudyPlan, StudyPhase, StudyPlanLevel } from '@/lib/types';
import { colors, fonts, radii, shadows, spacing } from '@/theme';

const LEVELS: StudyPlanLevel[] = ['Beginner', 'Intermediate', 'Advanced'];

const CADENCES = [
  { label: 'Light', value: 'Light (~3 h/week)' },
  { label: 'Moderate', value: 'Moderate (~5 h/week)' },
  { label: 'Intense', value: 'Intense (~8 h/week)' },
] as const;

const WEEK_OPTIONS = [1, 2, 3, 4] as const;

/** Preset goals for the dropdown; the "Custom goal" row keeps free text. */
const GOAL_OPTIONS = [
  'Understand the concepts',
  'Prepare for an exam',
  'Finish an assignment',
  'Build a project',
  'Improve speed and accuracy',
] as const;

const CUSTOM_GOAL = 'Custom goal';

/**
 * AI study-plan generator backed by POST /api/study-plan/generate/.
 * With a model saved in Settings the backend runs the BYOK branch through
 * the user's server-stored key; without one it is the legacy OpenRouter
 * flow. The subject is chosen from the shared subject catalog through a
 * searchable dropdown; the rest of the flow is unchanged.
 */
export default function StudyPlanScreen() {
  const router = useRouter();
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [weeks, setWeeks] = useState<number>(2);
  const [level, setLevel] = useState<StudyPlanLevel>('Intermediate');
  const [goalChoice, setGoalChoice] = useState<string>(GOAL_OPTIONS[0]);
  const [customGoal, setCustomGoal] = useState('');
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [cadence, setCadence] = useState<string>(CADENCES[1].value);
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Once a plan exists the setup form collapses into a summary row;
   *  tapping "Edit" re-expands it. */
  const [editing, setEditing] = useState(false);

  /** The goal value sent to the API: the preset as-is, or the custom text
   *  when the user picked "Custom goal". */
  const goalValue = goalChoice === CUSTOM_GOAL ? customGoal : goalChoice;

  /** The sticky generate button stays gray until a subject is chosen. */
  const generateBlocked = !subject;

  async function handleGenerate() {
    if (!subject) {
      setError('Choose a subject to build the plan around.');
      return;
    }
    setLoading(true);
    setError(null);
    setPlan(null);
    try {
      // The persisted AI settings (set in Settings) decide which path the
      // backend takes: with a saved model the BYOK branch runs through the
      // user's stored key; without one the request is the legacy OpenRouter
      // flow, byte-for-byte.
      const aiConfig = await loadAiConfig();
      const result = await generateStudyPlan({
        subject,
        topic: topic.trim() || undefined,
        weeks,
        level,
        goal: goalValue.trim() || 'Understand the concepts',
        cadence,
        ...(aiConfig.model
          ? { model: aiConfig.model, endpoint: aiConfig.endpoint || undefined }
          : {}),
      });
      setPlan(result);
    } catch (err) {
      // The backend answers 502/503 with fallback: true when OpenRouter is
      // missing or failing — surface that as an "AI unavailable" state.
      setError(err instanceof ApiError ? err.message : 'AI generation is currently unavailable.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen contentContainerStyle={formContentStyles}>
        <ScreenHeader
          title="Study plan"
          subtitle="Pick your settings and get an AI-built plan."
          onBack={() => router.back()}
        />

        {plan && !editing ? (
          <Card>
            <View style={summaryRowStyles}>
              <Text style={summaryTextStyles}>
                {`${subject} • ${weeks} week${weeks > 1 ? 's' : ''} • ${level}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit plan settings"
                hitSlop={8}
                onPress={() => setEditing(true)}
                style={editButtonStyles}
              >
                <Ionicons name="create-outline" size={14} color={colors.primary} />
                <Text style={editButtonTextStyles}>Edit</Text>
              </Pressable>
            </View>
          </Card>
        ) : (
        <Card>
          <SectionHeading
            title="Set up your plan"
            subtitle="These choices shape the preview."
          />

          <SubjectDropdown label="Subject" value={subject} onSelect={setSubject} />

          <SegmentedControl
            label="Timeframe"
            value={weeks}
            onChange={setWeeks}
            options={WEEK_OPTIONS.map((option) => ({
              label: `${option} week${option > 1 ? 's' : ''}`,
              value: option,
            }))}
          />

          <SegmentedControl
            label="Current level"
            value={level}
            onChange={setLevel}
            options={LEVELS.map((option) => ({ label: option, value: option }))}
          />

          {/* Goal: preset dropdown; the "Custom goal" row reveals a text field. */}
          <View style={goalGroupStyles}>
            <Text style={fieldLabelStyles}>Goal</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setGoalSheetOpen(true)}
              style={({ pressed }) => [goalFieldStyles, pressed ? { backgroundColor: colors.surfaceSoft } : null]}
            >
              <Text numberOfLines={1} style={goalValue.trim() ? goalValueStyles : goalPlaceholderStyles}>
                {goalValue.trim() || 'Choose a goal'}
              </Text>
              <Ionicons name="chevron-down-outline" size={18} color={colors.faint} />
            </Pressable>
            {goalChoice === CUSTOM_GOAL ? (
              <LabeledInput
                label="Custom goal"
                value={customGoal}
                onChangeText={setCustomGoal}
                placeholder="Describe your own goal"
                returnKeyType="done"
                style={{ minHeight: 44 }}
              />
            ) : null}
          </View>

          <Modal
            visible={goalSheetOpen}
            animationType="slide"
            onRequestClose={() => setGoalSheetOpen(false)}
          >
            <View style={sheetStyles}>
              <View style={sheetHeaderStyles}>
                <Text style={sheetEyebrowStyles}>Goal</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setGoalSheetOpen(false)}
                  style={sheetDoneStyles}
                >
                  <Text style={sheetDoneTextStyles}>Done</Text>
                </Pressable>
              </View>
              <View style={sheetListStyles}>
                {[...GOAL_OPTIONS, CUSTOM_GOAL].map((option) => {
                  const selected = option === goalChoice;
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setGoalChoice(option);
                        setGoalSheetOpen(false);
                      }}
                      style={({ pressed }) => [
                        sheetRowStyles,
                        selected ? sheetRowSelectedStyles : null,
                        pressed ? { backgroundColor: colors.surfaceSoft } : null,
                      ]}
                    >
                      {selected ? (
                        <Ionicons name="checkmark" size={18} color={colors.primary} />
                      ) : (
                        <View style={sheetRowIconGapStyles} />
                      )}
                      <Text numberOfLines={1} style={sheetRowTextStyles}>
                        {option === CUSTOM_GOAL ? 'Custom goal…' : option}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Modal>

          <SegmentedControl
            label="Weekly time"
            value={cadence}
            onChange={setCadence}
            options={CADENCES.map((option) => ({ label: option.label, value: option.value }))}
          />

          <LabeledInput
            label="Topic focus"
            hint="Optional — narrows the plan to a specific area."
            value={topic}
            onChangeText={setTopic}
            placeholder="e.g. eigenvectors, backprop"
            style={{ minHeight: 44 }}
          />

          {error ? <Text style={formErrorStyles}>{error}</Text> : null}
        </Card>
        )}

        {error ? (
          <View style={errorCardStyles}>
            <View style={errorHeadStyles}>
              <Ionicons name="close-circle" size={18} color={colors.danger} />
              <View>
                <Text style={errorTitleStyles}>AI study plans are currently unavailable.</Text>
                <Text style={errorBodyStyles}>{error}</Text>
              </View>
            </View>
            <PrimaryButton label="Try again" onPress={handleGenerate} style={{ marginTop: spacing.sm }} />
          </View>
        ) : null}

        {plan ? <PlanView plan={plan} subject={subject} /> : null}
      </Screen>

      {/* Sticky generate bar: full width, gray until a subject is chosen. */}
      <SafeAreaView edges={['bottom']} pointerEvents="box-none" style={stickyBarStyles}>
        <PrimaryButton
          label={loading ? 'Building preview…' : plan ? 'Regenerate plan' : 'Generate study plan'}
          loading={loading}
          disabled={generateBlocked}
          onPress={handleGenerate}
          style={
            !loading && generateBlocked
              ? { backgroundColor: colors.faint, elevation: 0, opacity: 1, shadowOpacity: 0 }
              : undefined
          }
        />
      </SafeAreaView>
    </View>
  );
}

/** Equal-width segmented control in one row - no wrapping; the selected
 *  segment is filled green with white text. */
function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={fieldLabelStyles}>{label}</Text>
      <View style={segmentRowStyles}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                segmentStyles,
                selected ? segmentSelectedStyles : null,
                pressed ? { opacity: 0.85 } : null,
              ]}
            >
              <Text numberOfLines={1} style={selected ? segmentTextSelectedStyles : segmentTextStyles}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Rendered study plan: one subtle attribution line, a compact quick-start
 * card, collapsible week cards (Week 1 open by default), and the tip.
 */
function PlanView({ plan, subject }: { plan: StudyPlan; subject: string }) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set([0]));

  function togglePhase(index: number) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  return (
    <View style={planCardStyles}>
      <View>
        <Text style={planTitleStyles}>{subject}</Text>
        <Text style={attributionStyles}>{plan.disclaimer || 'Preview'}</Text>
      </View>

      {plan.firstSteps.length > 0 ? (
        <View style={quickStartCardStyles}>
          <Text style={quickStartTitleStyles}>Quick start</Text>
          {plan.firstSteps.map((step, index) => (
            <View key={`${index}-${step}`} style={stepRowStyles}>
              <View style={idxBadgeStyles}>
                <Text style={idxBadgeTextStyles}>{index + 1}</Text>
              </View>
              <Text style={compactStepTextStyles}>{step}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {plan.phases.map((phase) => (
        <PhaseCard
          key={phase.index}
          phase={phase}
          expanded={expanded.has(phase.index)}
          onToggle={() => togglePhase(phase.index)}
        />
      ))}

      {plan.tip ? (
        <View style={tipStyles}>
          <Ionicons name="sparkles" size={15} color={colors.primary} />
          <Text style={tipTextStyles}>{plan.tip}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Collapsible week card: title + one-line summary when collapsed, topics
 *  and tasks (with right-aligned duration badges) when expanded. The title
 *  wraps instead of pushing the week tag off-screen. */
function PhaseCard({
  phase,
  expanded,
  onToggle,
}: {
  phase: StudyPhase;
  expanded: boolean;
  onToggle: () => void;
}) {
  const summary = `${phase.topics.length} topics · ${phase.activities.length} tasks`;
  return (
    <View style={phaseStyles}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => [phaseHeadStyles, pressed ? { opacity: 0.85 } : null]}
      >
        <View style={phaseTitleWrapStyles}>
          <Text style={h3Styles}>{phase.title}</Text>
          {!expanded ? <Text style={phaseSummaryStyles}>{summary}</Text> : null}
        </View>
        <View style={weekTagStyles}>
          <Text style={weekTagTextStyles}>{`Week ${phase.index + 1}`}</Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
      </Pressable>

      {expanded ? (
        <View style={phaseBodyStyles}>
          {phase.topics.length > 0 ? (
            <View style={chipRowStyles}>
              {phase.topics.map((entry) => (
                <View key={entry} style={topicPillStyles}>
                  <Text numberOfLines={1} style={topicPillTextStyles}>
                    {entry}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {phase.activities.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              {phase.activities.map((entry, index) => {
                const { sentence, duration } = splitDuration(entry);
                return (
                  <View key={`${index}-${entry}`} style={taskRowStyles}>
                    <View style={idxBadgeStyles}>
                      <Text style={idxBadgeTextStyles}>{index + 1}</Text>
                    </View>
                    <Text style={taskTextStyles}>{sentence}</Text>
                    {duration ? (
                      <View style={durationBadgeStyles}>
                        <Text style={durationBadgeTextStyles}>{duration}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}

          {phase.milestone ? (
            <View style={milestoneStyles}>
              <Ionicons name="checkmark" size={14} color={colors.success} />
              <Text style={milestoneTextStyles}>
                <Text style={{ fontWeight: '700' }}>By the end: </Text>
                {phase.milestone}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Presentation helper: split a trailing duration annotation off an
 * activity sentence ("Watch the lecture (~30 min)" -> sentence + "30 min")
 * so the duration renders as a right-aligned badge. Falls back to the
 * original text when nothing matching is present.
 */
const DURATION_PATTERN =
  /\(\s*(?:about\s+|approximately\s+|~\s*)?(\d+(?:\.\d+)?\s*(?:min|mins|minutes|hr|hrs|hours|h|day|days))\s*\)\s*[.!?]*\s*$/i;

function splitDuration(text: string): { sentence: string; duration: string | null } {
  const match = text.match(DURATION_PATTERN);
  if (!match || match.index === undefined) {
    return { sentence: text, duration: null };
  }
  const units = match[1].match(/(\d+(?:\.\d+)?)\s*(min|mins|minutes|hr|hrs|hours|h|day|days)/i);
  if (!units) {
    return { sentence: text, duration: null };
  }
  const value = units[1];
  const unit = units[2].toLowerCase();
  let duration: string;
  if (unit.startsWith('min')) {
    duration = `${value} min`;
  } else if (unit === 'h' || unit.startsWith('hour')) {
    duration = `${value} hr`;
  } else {
    duration = `${value} day${value === '1' ? '' : 's'}`;
  }
  const sentence = text.slice(0, match.index).replace(/[\s,;:–—-]+$/, '').trim() || text;
  return { sentence, duration };
}

// ---------------------------------------------------------------------------
// Styles - 16px screen padding, 8px spacing, 44px controls, 18px card radius
// ---------------------------------------------------------------------------

const formContentStyles: StyleProp<ViewStyle> = {
  gap: spacing.sm,
  paddingBottom: 140,
  paddingHorizontal: spacing.md,
  paddingTop: spacing.md,
};

/** Every field label on this screen uses this one style (12px, 600, AA). */
const fieldLabelStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
  fontWeight: '600',
};

const segmentRowStyles: StyleProp<ViewStyle> = {
  flexDirection: 'row',
  gap: spacing.sm,
};

const segmentStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.borderStrong,
  borderRadius: radii.input,
  borderWidth: 1,
  flex: 1,
  height: 44,
  justifyContent: 'center',
  paddingHorizontal: 6,
};

const segmentSelectedStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.primary,
  borderColor: colors.primary,
};

const segmentTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '600',
};

const segmentTextSelectedStyles: StyleProp<TextStyle> = {
  color: colors.surface,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const goalGroupStyles: StyleProp<ViewStyle> = {
  gap: spacing.sm,
};

const goalFieldStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: radii.input,
  borderWidth: 1,
  flexDirection: 'row',
  gap: spacing.sm,
  height: 44,
  justifyContent: 'space-between',
  paddingHorizontal: 13,
  ...shadows.card,
};

const goalValueStyles: StyleProp<TextStyle> = {
  color: colors.text,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 15,
};

const goalPlaceholderStyles: StyleProp<TextStyle> = {
  color: colors.faint,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 15,
};

const sheetStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.background,
  flex: 1,
  paddingBottom: 24,
};

const sheetHeaderStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  flexDirection: 'row',
  justifyContent: 'space-between',
  marginHorizontal: 14,
  marginTop: spacing.md,
};

const sheetEyebrowStyles: StyleProp<TextStyle> = {
  color: colors.faint,
  fontFamily: fonts.body,
  fontSize: 10,
  fontWeight: '700',
  letterSpacing: 1.4,
  textTransform: 'uppercase',
};

const sheetDoneStyles: StyleProp<ViewStyle> = {
  borderRadius: radii.button,
  minHeight: 36,
  paddingHorizontal: 12,
};

const sheetDoneTextStyles: StyleProp<TextStyle> = {
  color: colors.primary,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const sheetListStyles: StyleProp<ViewStyle> = {
  gap: 6,
  padding: 12,
  paddingTop: 8,
};

const sheetRowStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: radii.button,
  borderWidth: 1,
  flexDirection: 'row',
  gap: spacing.sm,
  height: 44,
  paddingHorizontal: 12,
};

const sheetRowSelectedStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.primarySoft,
  borderColor: colors.primary,
};

const sheetRowIconGapStyles: StyleProp<ViewStyle> = {
  width: 18,
};

const sheetRowTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '500',
};

const formErrorStyles: StyleProp<TextStyle> = {
  color: colors.danger,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '500',
};

const errorCardStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.dangerSoft,
  borderColor: 'rgba(180, 35, 24, 0.28)',
  borderRadius: radii.lg,
  borderWidth: 1,
  gap: spacing.sm,
  padding: 16,
};

const errorHeadStyles: StyleProp<ViewStyle> = {
  alignItems: 'flex-start',
  flexDirection: 'row',
  gap: spacing.sm,
};

const errorTitleStyles: StyleProp<TextStyle> = {
  color: colors.danger,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '700',
};

const errorBodyStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 13,
  lineHeight: 18,
  marginTop: 2,
};

const stickyBarStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.surface,
  borderTopColor: colors.border,
  borderTopWidth: 1,
  left: 0,
  paddingHorizontal: spacing.md,
  paddingBottom: spacing.md,
  paddingTop: spacing.md,
  right: 0,
  shadowColor: colors.text,
  shadowOffset: { height: -4, width: 0 },
  shadowOpacity: 0.06,
  shadowRadius: 8,
};

const planCardStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: radii.lg,
  borderWidth: 1,
  gap: spacing.md,
  padding: 16,
  ...shadows.soft,
};

const planTitleStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.heading,
  fontSize: 22,
  fontWeight: '600',
  letterSpacing: -0.5,
};

const attributionStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
  lineHeight: 17,
  marginTop: 4,
};

const h3Styles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.heading,
  fontSize: 16,
  fontWeight: '600',
  letterSpacing: -0.4,
};

const quickStartCardStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.surfaceSoft,
  borderRadius: radii.md,
  gap: spacing.sm,
  padding: 12,
};

const quickStartTitleStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const compactStepTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 13,
  lineHeight: 19,
};

const stepRowStyles: StyleProp<ViewStyle> = {
  alignItems: 'flex-start',
  flexDirection: 'row',
  gap: 10,
};

const idxBadgeStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.primarySoft,
  borderRadius: 10,
  height: 20,
  justifyContent: 'center',
  marginTop: 1,
  width: 20,
};

const idxBadgeTextStyles: StyleProp<TextStyle> = {
  color: colors.primary,
  fontFamily: fonts.body,
  fontSize: 11,
  fontWeight: '700',
};

const taskRowStyles: StyleProp<ViewStyle> = {
  alignItems: 'flex-start',
  flexDirection: 'row',
  gap: 8,
};

const taskTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 14,
  lineHeight: 20,
};

const durationBadgeStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: 999,
  borderWidth: 1,
  justifyContent: 'center',
  marginTop: 1,
  paddingHorizontal: 8,
  paddingVertical: 3,
};

const durationBadgeTextStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 11,
  fontWeight: '700',
};

const phaseStyles: StyleProp<ViewStyle> = {
  backgroundColor: colors.surfaceSoft,
  borderColor: colors.border,
  borderRadius: radii.md,
  borderWidth: 1,
  gap: spacing.sm,
  padding: spacing.md,
};

const phaseHeadStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  flexDirection: 'row',
  gap: spacing.sm,
  justifyContent: 'space-between',
};

const phaseTitleWrapStyles: StyleProp<ViewStyle> = {
  flex: 1,
  gap: 2,
};

const phaseSummaryStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
  lineHeight: 17,
};

const phaseBodyStyles: StyleProp<ViewStyle> = {
  gap: spacing.sm,
};

const weekTagStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.borderStrong,
  borderRadius: 999,
  borderWidth: 1,
  flexShrink: 0,
  justifyContent: 'center',
  paddingHorizontal: 9,
  paddingVertical: 3,
};

const weekTagTextStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 11,
  fontWeight: '700',
  letterSpacing: 0.5,
};

const chipRowStyles: StyleProp<ViewStyle> = {
  flexDirection: 'row',
  flexWrap: 'wrap',
  gap: 8,
};

const topicPillStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: 999,
  borderWidth: 1,
  justifyContent: 'center',
  maxWidth: '100%',
  paddingHorizontal: 10,
  paddingVertical: 4,
};

const topicPillTextStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 11,
  fontWeight: '500',
};

const milestoneStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  backgroundColor: colors.surface,
  borderRadius: radii.md,
  flexDirection: 'row',
  gap: spacing.sm,
  paddingHorizontal: 12,
  paddingVertical: 8,
};

const milestoneTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.body,
  flex: 1,
  fontSize: 12,
  lineHeight: 18,
};

const summaryRowStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  flexDirection: 'row',
  gap: spacing.sm,
};

const summaryTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '600',
  lineHeight: 20,
};

const editButtonStyles: StyleProp<ViewStyle> = {
  alignItems: 'center',
  flexDirection: 'row',
  gap: 4,
  paddingHorizontal: 8,
  paddingVertical: 6,
};

const editButtonTextStyles: StyleProp<TextStyle> = {
  color: colors.primary,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const tipStyles: StyleProp<ViewStyle> = {
  alignItems: 'flex-start',
  backgroundColor: colors.primarySoft,
  borderRadius: radii.md,
  flexDirection: 'row',
  gap: spacing.sm,
  padding: spacing.md,
};

const tipTextStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.body,
  flex: 1,
  fontSize: 14,
  lineHeight: 20,
};
