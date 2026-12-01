import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ConfirmModal } from '@/components/ConfirmModal';
import { DateStrip } from '@/components/DateStrip';
import { LabeledInput } from '@/components/LabeledInput';
import { SelectField } from '@/components/SelectField';
import {
  Avatar,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  InlineMessage,
  LabeledTextArea,
  LoadingState,
  Screen,
  ScreenHeader,
  SectionHeading,
} from '@/components/ui';
import { useAsyncData } from '@/hooks/useAsyncData';
import { ApiError, createBooking, getTutor, listTutors } from '@/lib/api';
import {
  groupSlotsByDate,
  makeClientToken,
  sortSlots,
  TIME_CHOICES,
} from '@/lib/booking';
import { formatDate, isValidDate, localDate, monthShort, nextDates } from '@/lib/datetime';
import { useAuth } from '@/stores/AuthProvider';
import type { Booking, BookingMode, TutorDetail, TutorSummary } from '@/lib/types';
import { colors, fonts, radii, spacing } from '@/theme';

interface BookingData {
  tutors: TutorSummary[];
  tutor: TutorDetail | null;
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }
  return value ?? '';
}

export default function BookingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    tutorId?: string;
    slotId?: string;
    custom?: string;
  }>();
  const { profile } = useAuth();
  const initialTutorId = firstParam(params.tutorId);
  const initialSlotId = firstParam(params.slotId);
  const initialCustom = firstParam(params.custom) === '1';

  const [tutorId, setTutorId] = useState(initialTutorId);
  const { data, loading, refreshing, error, reload, refresh } = useAsyncData<BookingData>(
    async () => {
      const tutors = await listTutors();
      const selectedId = tutorId || tutors[0]?.id || '';
      const tutor = selectedId ? await getTutor(selectedId) : null;
      return { tutors, tutor };
    },
    [tutorId],
  );

  const tutor = data?.tutor ?? null;
  const isStudent = (profile?.role ?? 'student') === 'student';

  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [notes, setNotes] = useState('');
  const [customMode, setCustomMode] = useState(initialCustom);
  const [selectedDate, setSelectedDate] = useState(localDate());
  const [selectedSlotId, setSelectedSlotId] = useState(initialSlotId);
  const [customDate, setCustomDate] = useState(localDate());
  const [customTime, setCustomTime] = useState('');
  const [mode, setMode] = useState<BookingMode>('Online');
  const [location, setLocation] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [success, setSuccess] = useState<Booking | null>(null);
  // Measured height of the sticky bottom bar (summary line + button + OS
  // inset) so the scroll content can always clear it.
  const [bottomBarHeight, setBottomBarHeight] = useState(0);

  const tokenRef = useRef(makeClientToken());

  const grouped = useMemo(() => groupSlotsByDate(tutor?.slots ?? []), [tutor?.slots]);
  const weekDates = useMemo(() => {
    const dates = nextDates(7);
    for (const date of Object.keys(grouped)) {
      if (!dates.includes(date)) {
        dates.push(date);
      }
    }
    return dates;
  }, [grouped]);

  const slotCounts = useMemo(
    () =>
      Object.fromEntries(
        weekDates.map((date) => [date, (grouped[date] ?? []).filter((slot) => !slot.reserved).length]),
      ),
    [grouped, weekDates],
  );

  const dateSlots = useMemo(() => sortSlots(grouped[selectedDate] ?? []), [grouped, selectedDate]);
  const selectedSlot = useMemo(
    () => (tutor?.slots ?? []).find((slot) => slot.id === selectedSlotId) ?? null,
    [selectedSlotId, tutor?.slots],
  );

  // Initialize subject/date when a different tutor is loaded.
  useEffect(() => {
    if (!tutor) {
      return;
    }
    setSubject((current) =>
      current && (tutor.subjects ?? []).includes(current) ? current : tutor.subjects?.[0] ?? '',
    );
    const withSlots = weekDates.find((date) => (grouped[date]?.length ?? 0) > 0);
    const initialSlot = initialSlotId
      ? (tutor.slots ?? []).find((slot) => slot.id === initialSlotId)
      : null;
    setSelectedDate(initialSlot?.date ?? withSlots ?? localDate());
    if (initialSlot) {
      setSelectedSlotId(initialSlot.id);
      setCustomMode(false);
    }
    // Reset when the tutor identity changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutor?.id]);

  // A new schedule selection is a new booking intent, so rotate the token.
  useEffect(() => {
    tokenRef.current = makeClientToken();
  }, [selectedSlotId, customMode, customDate, customTime, mode, subject]);

  function chooseCustom(next: boolean) {
    setCustomMode(next);
    setFormError(null);
    if (next) {
      setSelectedSlotId('');
    }
  }

  function changeTutor(nextTutorId: string) {
    setTutorId(nextTutorId);
    setSelectedSlotId('');
    setCustomMode(false);
    setTopic('');
    setNotes('');
    setFormError(null);
  }

  const activeMode: BookingMode = customMode ? mode : selectedSlot?.mode ?? 'Online';
  const activeTime = customMode ? customTime : selectedSlot?.time ?? '';
  const activeDate = customMode ? customDate : selectedSlot?.date ?? selectedDate;

  function validate(): string | null {
    if (!tutor) {
      return 'Choose a tutor first.';
    }
    if (!isStudent) {
      return 'Only student accounts can create bookings.';
    }
    if (!subject) {
      return 'Choose a subject.';
    }
    if (!topic.trim()) {
      return 'Tell the tutor what you want help with.';
    }
    if (customMode) {
      if (!isValidDate(customDate)) {
        return 'Use a valid date in YYYY-MM-DD format.';
      }
      if (!customTime) {
        return 'Choose a preferred time.';
      }
      if (mode === 'Offline' && !location.trim()) {
        return 'Add a meeting location for an offline request.';
      }
    } else if (!selectedSlot) {
      return 'Choose one of the available slots.';
    } else if (selectedSlot.reserved) {
      return 'That slot is already reserved. Pick another time.';
    }
    return null;
  }

  function handleSubmit() {
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }
    setFormError(null);
    setReviewOpen(true);
  }

  async function sendRequest() {
    setReviewOpen(false);
    setSubmitting(true);
    try {
      const base = {
        subject,
        topic: topic.trim(),
        notes: notes.trim(),
        client_token: tokenRef.current,
      };
      const booking = customMode
        ? await createBooking({
            ...base,
            tutor: tutor!.id,
            date: customDate,
            time: customTime,
            mode,
            location: mode === 'Offline' ? location.trim() : '',
            custom: true,
          })
        : await createBooking({
            ...base,
            slot_id: selectedSlot!.id,
          });
      setSuccess(booking);
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : 'Could not send the booking request.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function startAnother() {
    setSuccess(null);
    setTopic('');
    setNotes('');
    setSelectedSlotId('');
    setCustomTime('');
    setLocation('');
    setFormError(null);
    tokenRef.current = makeClientToken();
  }

  if (success) {
    return (
      <KeyboardAvoidingView style={fullScreenStyles} behavior="padding">
        <SafeAreaView style={fullScreenStyles} edges={['top', 'left', 'right']}>
          <ScrollView
            style={flexOneStyles}
            contentContainerStyle={successContentStyles}
            keyboardShouldPersistTaps="handled"
          >
            {/* One light-green card: 16px radius, 1px green border, 20px inner
                padding so the text never touches the edges. */}
            <View style={successCardStyles}>
              <View style={successHeroStyles}>
                <View style={successIconStyles}>
                  <Ionicons name="checkmark" size={32} color={colors.surface} />
                </View>
                <Text style={successTitleStyles}>Request sent!</Text>
                <Text style={successSubtitleStyles}>
                  The tutor will confirm or suggest another time.
                </Text>
              </View>

              {/* Detail rows: label left, value right, thin dividers in between. */}
              <View style={successDetailsStyles}>
                <View style={successRowStyles}>
                  <Text style={successRowLabelStyles}>Subject</Text>
                  <Text style={successRowValueStyles}>{success.subject}</Text>
                </View>
                <View style={successDividerStyles} />
                <View style={successRowStyles}>
                  <Text style={successRowLabelStyles}>When</Text>
                  <Text style={successRowValueStyles}>
                    {formatDate(success.date)} at {success.time}
                  </Text>
                </View>
                <View style={successDividerStyles} />
                <View style={successRowStyles}>
                  <Text style={successRowLabelStyles}>Mode</Text>
                  <Text style={successRowValueStyles}>{success.mode}</Text>
                </View>
                {success.location ? (
                  <>
                    <View style={successDividerStyles} />
                    <View style={successRowStyles}>
                      <Text style={successRowLabelStyles}>Location</Text>
                      <Text style={successRowValueStyles}>{success.location}</Text>
                    </View>
                  </>
                ) : null}
                <View style={successDividerStyles} />
                <View style={successRowStyles}>
                  <Text style={successRowLabelStyles}>Status</Text>
                  <View style={pendingPillStyles}>
                    <Text style={pendingPillTextStyles}>{success.display_status || success.status}</Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Actions with 12px spacing: primary, outlined, text link. */}
            <View style={successActionsStyles}>
              <PrimaryButton
                label="View my requests"
                onPress={() => router.replace('/(tabs)/requests')}
              />
              <Pressable
                accessibilityRole="button"
                onPress={startAnother}
                style={({ pressed }) => [secondaryWideStyles, pressed ? { opacity: 0.8 } : null]}
              >
                <Text style={secondaryWideTextStyles}>Book another session</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/(tabs)/dashboard')}
                style={({ pressed }) => [textLinkStyles, pressed ? { opacity: 0.7 } : null]}
              >
                <Text style={textLinkTextStyles}>Back to dashboard</Text>
              </Pressable>
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    );
  }

  if (loading && !data) {
    return (
      <Screen>
        <ScreenHeader title="Book a session" onBack={() => router.back()} />
        <LoadingState label="Loading booking options..." />
      </Screen>
    );
  }

  if (error && !data) {
    return (
      <Screen>
        <ScreenHeader title="Book a session" onBack={() => router.back()} />
        <ErrorState message={error} onRetry={reload} />
      </Screen>
    );
  }

  if (!tutor) {
    return (
      <Screen>
        <ScreenHeader title="Book a session" onBack={() => router.back()} />
        <EmptyState
          icon="people-outline"
          title="No tutors available yet."
          body="A tutor needs to register before a session can be requested."
          action={<PrimaryButton label="Back to find tutors" onPress={() => router.replace('/(tabs)/find')} />}
        />
      </Screen>
    );
  }

  const tutorName = tutor.full_name?.trim() || tutor.username;
  const tutorOptions = (data?.tutors ?? []).map((item) => ({
    value: item.id,
    label: item.full_name?.trim() || item.username,
    description: (item.subjects ?? []).slice(0, 3).join(', '),
  }));

  return (
    <KeyboardAvoidingView style={fullScreenStyles} behavior="padding">
      <SafeAreaView style={fullScreenStyles} edges={['top', 'left', 'right']}>
        <ScrollView
          style={flexOneStyles}
          contentContainerStyle={[bookingContentStyles, { paddingBottom: bottomBarHeight || undefined }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        >
          <ScreenHeader
            title="Book a session"
            subtitle="Pick a published slot or ask for a custom time."
            onBack={() => router.back()}
          />

          {!isStudent ? (
            <InlineMessage tone="warning">
              Only student accounts can create bookings. Switch to a student account to request a
              session.
            </InlineMessage>
          ) : null}

          {/* One compact card: the tutor identity (avatar, name, status) with a
              small "N slots open" label, plus the subject (and tutor, when the
              screen was not opened from a tutor's page) pickers. */}
          <Card style={{ gap: spacing.sm }}>
            <View style={tutorRowStyles}>
              <Avatar name={tutorName} accent={tutor.accent || colors.primary} size={40} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={tutorNameStyles}>{tutorName}</Text>
                <Text style={tutorMetaStyles}>
                  {tutor.rating ? `${tutor.rating.toFixed(1)} rating` : 'New tutor'}
                </Text>
              </View>
              <Text style={[slotOpenLabelStyles, tutor.open_slots_next_7d ? null : { color: colors.faint }]}>
                {tutor.open_slots_next_7d} {tutor.open_slots_next_7d === 1 ? 'slot' : 'slots'} open
              </Text>
            </View>
            {!initialTutorId ? (
              <SelectField
                label="Tutor"
                value={tutor.id}
                options={tutorOptions}
                onSelect={changeTutor}
                searchable
              />
            ) : null}
            <SelectField
              label="Subject"
              value={subject}
              options={(tutor.subjects ?? []).map((item) => ({ value: item, label: item }))}
              onSelect={setSubject}
              placeholder="Choose a subject"
            />
          </Card>

          <Card style={{ gap: spacing.sm }}>
            <SectionHeading title="Schedule" subtitle="Use a visible slot or ask for another time." />
            <View style={segmentedStyles}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: !customMode }}
                onPress={() => chooseCustom(false)}
                style={({ pressed }) => [
                  segmentStyles,
                  !customMode ? segmentSelectedStyles : null,
                  pressed ? { opacity: 0.9 } : null,
                ]}
              >
                <Text style={!customMode ? segmentTitleSelectedStyles : segmentTitleStyles}>
                  Available slot
                </Text>
                <Text style={!customMode ? segmentDescSelectedStyles : segmentDescStyles}>
                  Published times
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: customMode }}
                onPress={() => chooseCustom(true)}
                style={({ pressed }) => [
                  segmentStyles,
                  customMode ? segmentSelectedStyles : null,
                  pressed ? { opacity: 0.9 } : null,
                ]}
              >
                <Text style={customMode ? segmentTitleSelectedStyles : segmentTitleStyles}>
                  Custom time
                </Text>
                <Text style={customMode ? segmentDescSelectedStyles : segmentDescStyles}>
                  Ask for a time
                </Text>
              </Pressable>
            </View>

            {!customMode ? (
              <View style={{ gap: spacing.sm }}>
                <DateStrip
                  dates={weekDates}
                  selected={selectedDate}
                  onSelect={(date) => {
                    setSelectedDate(date);
                    setSelectedSlotId('');
                  }}
                  counts={slotCounts}
                  monthLabel={`${monthShort(selectedDate)} ${selectedDate.slice(0, 4)}`}
                />
                {dateSlots.length === 0 ? (
                  <EmptyState
                    icon="calendar-clear-outline"
                    title="No slots on this day"
                    body="Choose another day or switch to a custom time request."
                  />
                ) : (
                  <View style={{ gap: spacing.sm }}>
                    {dateSlots.map((slot) => {
                      const chosen = slot.id === selectedSlotId;
                      // One tidy line: "15:00 • Online • 60 min" (location
                      // joins in for offline slots).
                      const slotLine = [
                        slot.time,
                        slot.mode,
                        slot.mode === 'Offline' && slot.location ? slot.location : null,
                        `${slot.duration} min`,
                      ]
                        .filter(Boolean)
                        .join(' • ');
                      return (
                        <Pressable
                          key={slot.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: chosen, disabled: slot.reserved }}
                          accessibilityLabel={slotLine}
                          disabled={slot.reserved}
                          onPress={() => setSelectedSlotId(slot.id)}
                          style={({ pressed }) => [
                            slotRowStyles,
                            chosen ? slotRowSelectedStyles : null,
                            slot.reserved ? slotRowReservedStyles : null,
                            pressed ? { opacity: 0.85 } : null,
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[slotLineStyles, slot.reserved ? { color: colors.faint } : null]}
                          >
                            {slotLine}
                          </Text>
                          {slot.reserved ? (
                            <View style={reservedPillStyles}>
                              <Text style={reservedPillTextStyles}>Reserved</Text>
                            </View>
                          ) : chosen ? (
                            <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                          ) : (
                            <Ionicons name="ellipse-outline" size={20} color={colors.faint} />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : (
              <View style={{ gap: spacing.sm }}>
                <DateStrip
                  dates={nextDates(14)}
                  selected={customDate}
                  onSelect={setCustomDate}
                  monthLabel={`${monthShort(customDate)} ${customDate.slice(0, 4)}`}
                />
                <LabeledInput
                  label="Date (YYYY-MM-DD)"
                  value={customDate}
                  onChangeText={setCustomDate}
                  placeholder="2026-11-20"
                  autoCapitalize="none"
                  hint="The tutor can accept, decline, or suggest another time."
                />
                <View style={{ gap: spacing.sm }}>
                  <Text style={fieldLabelStyles}>Preferred time</Text>
                  <View style={chipRowStyles}>
                    {TIME_CHOICES.map((time) => (
                      <Chip
                        key={time}
                        label={time}
                        selected={customTime === time}
                        onPress={() => setCustomTime(time)}
                      />
                    ))}
                  </View>
                </View>
                <View style={{ gap: spacing.sm }}>
                  <Text style={fieldLabelStyles}>Session mode</Text>
                  <View style={chipRowStyles}>
                    {(['Online', 'Offline'] as BookingMode[]).map((option) => (
                      <Chip
                        key={option}
                        label={option}
                        selected={mode === option}
                        onPress={() => {
                          setMode(option);
                          if (option === 'Online') {
                            setLocation('');
                          }
                        }}
                      />
                    ))}
                  </View>
                </View>
                {mode === 'Offline' ? (
                  <LabeledInput
                    label="Meeting location"
                    value={location}
                    onChangeText={setLocation}
                    placeholder="e.g. Library study zone, 2nd floor"
                  />
                ) : null}
                <InlineMessage tone="info">
                  The request stays pending until the tutor accepts your preferred time.
                </InlineMessage>
              </View>
            )}
          </Card>

          <Card style={{ gap: spacing.sm }}>
            <SectionHeading
              title="What do you need help with?"
              subtitle="A little context helps the tutor prepare."
            />
            <LabeledInput
              label="Topic"
              value={topic}
              onChangeText={setTopic}
              placeholder="What do you want to focus on?"
            />
            <LabeledTextArea
              label="Additional notes (optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything else the tutor should know?"
              minHeight={70}
            />
          </Card>

          {formError ? <InlineMessage tone="danger">{formError}</InlineMessage> : null}
        </ScrollView>

        {/* Sticky bottom bar: one summary line ("Tutor • Date • Mode") directly
            above the full-width submit button; the bottom padding clears the
            system navigation. The measured bar height becomes the scroll
            content's bottom padding so nothing hides behind the bar. */}
        <View
          onLayout={(event) => setBottomBarHeight(event.nativeEvent.layout.height)}
          style={[stickyBarStyles, { paddingBottom: insets.bottom + spacing.sm }]}
        >
          <Text numberOfLines={1} style={summaryLineStyles}>
            {`${tutorName} • ${activeDate ? formatDate(activeDate) : 'Choose a date'} • ${activeMode}`}
          </Text>
          <PrimaryButton
            label={submitting ? 'Sending request...' : 'Submit request'}
            loading={submitting}
            disabled={!isStudent}
            onPress={handleSubmit}
          />
        </View>

        <ConfirmModal
          visible={reviewOpen}
          title="Send this request?"
          message={
            activeDate
              ? `${subject} on ${formatDate(activeDate)}${
                  activeTime ? ` at ${activeTime}` : ''
                } with ${tutorName} - ${activeMode}. It will appear as Pending until the tutor responds.`
              : undefined
          }
          confirmLabel="Send request"
          loading={submitting}
          onConfirm={sendRequest}
          onCancel={() => setReviewOpen(false)}
        />
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

/* --- "Request sent" screen ------------------------------------------- */

/* 16px screen padding; card sits in the upper-middle of the screen. */
const successContentStyles = {
  gap: spacing.md,
  paddingBottom: spacing.xl,
  paddingHorizontal: spacing.md,
  paddingTop: spacing.md,
};

/* ONE light-green card: thin green border, 16px radius, 20px inner padding. */
const successCardStyles = {
  backgroundColor: colors.primarySoft,
  borderColor: colors.primary,
  borderRadius: 16,
  borderWidth: 1,
  gap: 16,
  padding: 20,
};

const successHeroStyles = {
  alignItems: 'center' as const,
  gap: 10,
};

/* Centered 64px green check. */
const successIconStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.primary,
  borderRadius: 32,
  height: 64,
  justifyContent: 'center' as const,
  width: 64,
};

const successTitleStyles = {
  color: colors.text,
  fontFamily: fonts.heading,
  fontSize: 20,
  fontWeight: '700' as const,
};

/* WCAG-AA secondary text: muted (#58616D on the light-green card ≈ 6:1). */
const successSubtitleStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 13,
};

const successDetailsStyles = {
  alignSelf: 'stretch' as const,
};

const successRowStyles = {
  alignItems: 'center' as const,
  flexDirection: 'row' as const,
  gap: spacing.sm,
  justifyContent: 'space-between' as const,
  paddingVertical: 10,
};

/* Thin green divider between detail rows. */
const successDividerStyles = {
  backgroundColor: 'rgba(11, 143, 104, 0.16)',
  height: 1,
};

const successRowLabelStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '600' as const,
};

const successRowValueStyles = {
  color: colors.text,
  flexShrink: 1,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '600' as const,
  textAlign: 'right' as const,
};

/* Small amber "Pending" pill (the web's warning tone). */
const pendingPillStyles = {
  alignItems: 'center' as const,
  backgroundColor: '#FEF3C7',
  borderColor: '#F59E0B',
  borderRadius: 999,
  borderWidth: 1,
  justifyContent: 'center' as const,
  paddingHorizontal: 10,
  paddingVertical: 3,
};

const pendingPillTextStyles = {
  color: '#92400E',
  fontFamily: fonts.body,
  fontSize: 11,
  fontWeight: '700' as const,
};

/* 12px spacing between the three actions. */
const successActionsStyles = {
  gap: 12,
};

const textLinkStyles = {
  alignItems: 'center' as const,
  paddingVertical: 4,
};

const textLinkTextStyles = {
  color: colors.primaryDark,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '600' as const,
};

const secondaryWideStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.surface,
  borderColor: colors.borderStrong,
  borderRadius: radii.button,
  borderWidth: 1,
  justifyContent: 'center' as const,
  minHeight: 44,
};

const secondaryWideTextStyles = {
  color: colors.primaryDark,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '700' as const,
};

/* Compact tutor row inside the merged tutor + subject card. */
const tutorRowStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.surfaceSoft,
  borderRadius: radii.md,
  flexDirection: 'row' as const,
  gap: spacing.sm,
  padding: spacing.sm,
};

const tutorNameStyles = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '700' as const,
};

const tutorMetaStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 11,
};

/* Small "N slots open" label on the tutor row (green when there are slots).
   flexShrink 0: a long tutor name may wrap, but the label is never squeezed
   or covered. */
const slotOpenLabelStyles = {
  color: colors.primaryDark,
  flexShrink: 0,
  fontFamily: fonts.body,
  fontSize: 11,
  fontWeight: '700' as const,
};

/* Segmented control: Available slot / Custom time. The selected segment is a
   filled-green pill; the container is a soft-gray track. */
const segmentedStyles = {
  backgroundColor: colors.surfaceSoft,
  borderRadius: radii.input,
  flexDirection: 'row' as const,
  gap: 4,
  padding: 4,
};

const segmentStyles = {
  alignItems: 'center' as const,
  borderRadius: 6,
  flex: 1,
  gap: 2,
  paddingHorizontal: 10,
  paddingVertical: 8,
};

const segmentSelectedStyles = {
  backgroundColor: colors.primary,
};

const segmentTitleStyles = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700' as const,
};

const segmentTitleSelectedStyles = {
  color: colors.surface,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700' as const,
};

const segmentDescStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 11,
  lineHeight: 15,
};

const segmentDescSelectedStyles = {
  color: 'rgba(255,255,255,0.85)',
  fontFamily: fonts.body,
  fontSize: 11,
  lineHeight: 15,
};

/* Time slot row: one line ("15:00 • Online • 60 min") + state icon.
   Unselected = clean white; selected = light green fill + green border. */
const slotRowStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: radii.md,
  borderWidth: 1,
  flexDirection: 'row' as const,
  gap: spacing.sm,
  minHeight: 50,
  paddingHorizontal: spacing.md,
};

const slotRowSelectedStyles = {
  backgroundColor: colors.primarySoft,
  borderColor: colors.primary,
};

/* Reserved row: grayed-out surface (the text is grayed inline). */
const slotRowReservedStyles = {
  backgroundColor: colors.surfaceSoft,
};

/* Small "Reserved" pill: 12px text, 4px/10px padding - sits at the right
   edge (16px row padding) in the same spot as the radio icon, centered. */
const reservedPillStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.dangerSoft,
  borderColor: colors.danger,
  borderRadius: 999,
  borderWidth: 1,
  justifyContent: 'center' as const,
  paddingHorizontal: 10,
  paddingVertical: 4,
};

const reservedPillTextStyles = {
  color: colors.danger,
  fontFamily: fonts.body,
  fontSize: 12,
  fontWeight: '700' as const,
};

const slotLineStyles = {
  color: colors.text,
  flex: 1,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '500' as const,
};

/* Sticky bottom bar: 3-line summary + full-width submit button. */
const fullScreenStyles = {
  backgroundColor: colors.background,
  flex: 1,
};

const flexOneStyles = {
  flex: 1,
};

/* 16px screen padding, 8px spacing between blocks. */
const bookingContentStyles = {
  gap: spacing.sm,
  paddingBottom: spacing.md,
  paddingHorizontal: spacing.md,
  paddingTop: spacing.md,
};

const stickyBarStyles = {
  backgroundColor: colors.surface,
  borderTopColor: colors.border,
  borderTopWidth: 1,
  gap: spacing.sm,
  paddingHorizontal: spacing.md,
  paddingTop: spacing.sm,
};

/* One-line sticky-bar summary ("Tutor • Date • Mode"). */
const summaryLineStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
};

const fieldLabelStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
  fontWeight: '600' as const,
};

const chipRowStyles = {
  flexDirection: 'row' as const,
  flexWrap: 'wrap' as const,
  gap: 6,
};
