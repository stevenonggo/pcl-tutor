import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { PrimaryButton } from '@/components/PrimaryButton';
import { LabeledInput } from '@/components/LabeledInput';
import {
  Avatar,
  Badge,
  Card,
  InlineMessage,
  KeyValue,
  LabeledTextArea,
  LoadingState,
  Screen,
  ScreenHeader,
  SectionHeading,
} from '@/components/ui';
import { API_BASE } from '@/lib/config';
import { useAuth } from '@/stores/AuthProvider';
import { colors, fonts, radii, spacing } from '@/theme';

export default function ProfileScreen() {
  const router = useRouter();
  const { profile, updateProfile, signOut } = useAuth();

  const [fullName, setFullName] = useState('');
  const [major, setMajor] = useState('');
  const [semester, setSemester] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) {
      return;
    }
    setFullName(profile.full_name ?? '');
    setMajor(profile.major ?? '');
    setSemester(profile.semester ?? '');
    setBio(profile.bio ?? '');
  }, [profile]);

  if (!profile) {
    return (
      <Screen>
        <ScreenHeader title="Profile" />
        <LoadingState label="Loading your profile..." />
      </Screen>
    );
  }

  const isTutor = profile.role === 'tutor';
  const displayName = profile.full_name?.trim() || profile.username;

  // The Save button is disabled until an editable field actually differs from
  // the saved profile (derived from the existing state - no extra state).
  const dirty =
    fullName !== (profile.full_name ?? '') ||
    major !== (profile.major ?? '') ||
    semester !== (profile.semester ?? '') ||
    bio !== (profile.bio ?? '');

  async function save() {
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      await updateProfile({ full_name: fullName, major, semester, bio });
      setFeedback('Profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  }

  // 64px bottom padding keeps the "Sign out" row clear of the bottom tab bar.
  return (
    <Screen contentContainerStyle={{ paddingHorizontal: spacing.md, paddingBottom: 64 }}>
      <ScreenHeader
        eyebrow="Your account"
        title="Profile"
        subtitle="Keep your details current so tutors and students know who they are meeting."
      />

      {feedback ? <InlineMessage tone="success">{feedback}</InlineMessage> : null}
      {error ? <InlineMessage tone="danger">{error}</InlineMessage> : null}

      {/* Identity card: one avatar, name, email, role badge, and the two stat tiles. */}
      <Card style={{ gap: spacing.md }}>
        <View style={identityStyles}>
          <Avatar name={displayName} accent={profile.accent || colors.primary} size={62} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={identityNameStyles}>{displayName}</Text>
            <Text style={identityMetaStyles}>{profile.email}</Text>
            <View style={identityBadgeRowStyles}>
              <Badge label={isTutor ? 'Tutor / Mentor' : 'Student / Mentee'} tone={isTutor ? 'info' : 'success'} />
              {profile.is_demo ? <Badge label="Demo" tone="neutral" /> : null}
            </View>
          </View>
        </View>

        {/* Tutors: a single full-width Sessions tile (Rating is hidden for
            them). Students keep both tiles side by side. */}
        {isTutor ? (
          <View style={statTileStyles}>
            <Text style={statTileLabelStyles}>Sessions</Text>
            <Text style={statTileValueStyles}>{String(profile.sessions_count)}</Text>
          </View>
        ) : (
          <View style={statRowStyles}>
            <View style={statTileStyles}>
              <Text style={statTileLabelStyles}>Rating</Text>
              <Text style={statTileValueStyles}>{profile.rating ? profile.rating.toFixed(1) : 'New'}</Text>
            </View>
            <View style={statTileStyles}>
              <Text style={statTileLabelStyles}>Sessions</Text>
              <Text style={statTileValueStyles}>{String(profile.sessions_count)}</Text>
            </View>
          </View>
        )}

        {isTutor ? (
          <View style={{ gap: 6 }}>
            <Text style={labelStyles}>Teaching subjects</Text>
            <View style={chipRowStyles}>
              {(profile.subjects ?? []).length ? (
                profile.subjects.map((subject) => (
                  <Badge key={subject} label={subject} tone="info" />
                ))
              ) : (
                <Text style={mutedStyles}>No subjects selected yet.</Text>
              )}
            </View>
          </View>
        ) : null}
      </Card>

      {/* Edit form: one card, uniform field heights. Students keep Major +
          Semester side by side; those fields are student-only, so the tutor
          form hides them and stays just Full name + Short bio. */}
      <Card style={{ gap: spacing.md }}>
        <SectionHeading title="Edit your profile" subtitle="Changes are saved to your PCL Tutor account." />
        <LabeledInput label="Full name" value={fullName} onChangeText={setFullName} placeholder="Your full name" />
        {isTutor ? null : (
          <View style={fieldRowStyles}>
            <LabeledInput
              label="Major"
              value={major}
              onChangeText={setMajor}
              placeholder="e.g. Computer Science"
              containerStyle={{ flex: 1 }}
            />
            <LabeledInput
              label="Semester"
              value={semester}
              onChangeText={setSemester}
              placeholder="e.g. 3rd"
              keyboardType="number-pad"
              containerStyle={{ flex: 1 }}
            />
          </View>
        )}
        <LabeledTextArea
          label="Short bio"
          value={bio}
          onChangeText={setBio}
          placeholder="One or two lines about you - how you like to learn or teach."
          minHeight={90}
        />
        <PrimaryButton
          label="Save changes"
          loading={saving}
          disabled={saving || !dirty}
          onPress={save}
        />
      </Card>

      {/* The single Settings row - a normal list item (the bottom nav covers the
          other shortcuts, so they are not repeated here). The gear chip was
          dropped so the row reads as a plain, tidy list entry. */}
      <Card>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open settings: AI key and model"
          onPress={() => router.push('/(private)/settings')}
          style={({ pressed }) => [settingsRowStyles, pressed ? { opacity: 0.85 } : null]}
        >
          <View style={{ flex: 1 }}>
            <Text style={settingsRowTitleStyles}>Settings</Text>
            <Text style={settingsRowBodyStyles}>AI key and model for study plans.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>
      </Card>

      {/* API target is operator/debug information - only shown in debug builds. */}
      {__DEV__ ? (
        <Card>
          <KeyValue label="API target" value={API_BASE} />
        </Card>
      ) : null}

      {/* Sign out: quiet outlined danger button, clear spacing above from the screen gap. */}
      <Pressable
        accessibilityRole="button"
        onPress={signOut}
        style={({ pressed }) => [signOutStyles, pressed ? { opacity: 0.85 } : null]}
      >
        <Ionicons name="log-out-outline" size={18} color={colors.danger} />
        <Text style={signOutTextStyles}>Sign out</Text>
      </Pressable>
    </Screen>
  );
}

const labelStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 10,
  fontWeight: '700' as const,
  letterSpacing: 1.1,
  textTransform: 'uppercase' as const,
};

const chipRowStyles = {
  flexDirection: 'row' as const,
  flexWrap: 'wrap' as const,
  gap: 6,
};

const mutedStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
};

const identityStyles = {
  alignItems: 'center' as const,
  flexDirection: 'row' as const,
  gap: spacing.md,
};

const identityNameStyles = {
  color: colors.text,
  fontFamily: fonts.heading,
  fontSize: 20,
  fontWeight: '600' as const,
  letterSpacing: -0.4,
};

const identityMetaStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
};

const identityBadgeRowStyles = {
  flexDirection: 'row' as const,
  flexWrap: 'wrap' as const,
  gap: 6,
  marginTop: 2,
};

/* Two small stat tiles side by side (Rating / Sessions), 8px gap, 12px radius. */
const statRowStyles = {
  flexDirection: 'row' as const,
  gap: spacing.sm,
};

const statTileStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.surfaceSoft,
  borderColor: colors.border,
  borderRadius: radii.md,
  borderWidth: 1,
  flex: 1,
  gap: 2,
  padding: spacing.md,
};

const statTileLabelStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 10,
  fontWeight: '700' as const,
  letterSpacing: 0.6,
  textTransform: 'uppercase' as const,
};

const statTileValueStyles = {
  color: colors.text,
  fontFamily: fonts.heading,
  fontSize: 18,
  fontWeight: '600' as const,
};

/* Edit form: Major + Semester share one row, each field keeps the 46px height. */
const fieldRowStyles = {
  flexDirection: 'row' as const,
  gap: spacing.sm,
};

/* The Settings row: plain text + chevron. No inner padding - the Card already
   pads 16px all around, so the row sits flush inside it and the card stays
   short (no extra empty space at the bottom). */
const settingsRowStyles = {
  alignItems: 'center' as const,
  flexDirection: 'row' as const,
  gap: spacing.md,
};

const settingsRowTitleStyles = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 14,
  fontWeight: '700' as const,
};

const settingsRowBodyStyles = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 12,
  marginTop: 2,
};

/* Quiet outlined danger sign-out: white surface, 1px danger border. */
const signOutStyles = {
  alignItems: 'center' as const,
  backgroundColor: colors.surface,
  borderColor: colors.danger,
  borderRadius: radii.button,
  borderWidth: 1,
  flexDirection: 'row' as const,
  gap: 8,
  justifyContent: 'center' as const,
  minHeight: 46,
};

const signOutTextStyles = {
  color: colors.danger,
  fontFamily: fonts.body,
  fontSize: 15,
  fontWeight: '700' as const,
};
