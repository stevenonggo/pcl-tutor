import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { Link } from 'expo-router';

import { LabeledInput } from '@/components/LabeledInput';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SubjectMultiSelect } from '@/components/SubjectMultiSelect';
import { ApiError } from '@/lib/api';
import { API_BASE } from '@/lib/config';
import type { UserRole } from '@/lib/types';
import { useAuth } from '@/stores/AuthProvider';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts, radii, spacing } from '@/theme';

/**
 * Account creation against the Django backend (POST /api/register/),
 * mirroring the website's register card: a role switch plus role-specific
 * fields (major for students, teaching subjects for tutors).
 *
 * The backend only accepts username/email/password and creates every account
 * as a student, so the selected role is completed after sign-in: tutors are
 * promoted via POST /api/profile/become-tutor/ and the role-specific fields
 * are saved with the profile PATCH. Both calls live in the auth store's
 * signUp and keep the session signed in if the extra setup fails.
 */
export default function RegisterScreen() {
  const { signUp } = useAuth();
  const [role, setRole] = useState<UserRole>('student');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [major, setMajor] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [subjects, setSubjects] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Password visibility toggles (purely visual - the values never change).
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  // "Minimum 8 characters." helper: visible while the password field is
  // focused, or after it was left with a too-short value.
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  const insets = useSafeAreaInsets();

  function toggleSubject(subject: string) {
    setSubjects((current) =>
      current.includes(subject) ? current.filter((item) => item !== subject) : [...current, subject],
    );
  }

  function validate(): string | null {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return 'Enter a valid email address.';
    }
    if (password.length < 8) {
      return 'Use a password with at least 8 characters.';
    }
    if (password !== confirm) {
      return 'Passwords do not match.';
    }
    if (role === 'tutor' && subjects.length === 0) {
      return 'Pick at least one subject you will teach.';
    }
    return null;
  }

  async function handleSubmit() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await signUp(
        {
          // The backend signs accounts in by username, so - just like the
          // website - the email address doubles as the username.
          username: email.trim(),
          email: email.trim(),
          password,
        },
        {
          role,
          fullName,
          major: role === 'student' ? major : undefined,
          subjects: role === 'tutor' ? subjects : undefined,
        },
      );
      // Success: the (auth) group layout redirects to the tabs.
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not create the account. Check the API address and try again.',
      );
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={screenStyles}
      behavior="padding"
    >
      <ScrollView
        contentContainerStyle={[contentStyles, { paddingBottom: insets.bottom + spacing.lg }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={brandStyles}>
          <Text style={titleStyles}>Create your account</Text>
          <Text style={subtitleStyles}>Pick a role and set up your profile</Text>
        </View>

        <View style={roleSwitchStyles} accessibilityLabel="Choose your role">
          {roleOptions.map((option) => {
            const selected = role === option.role;
            return (
              <Pressable
                key={option.role}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  setRole(option.role);
                  setError(null);
                }}
                style={({ pressed }) => [
                  roleCardStyles,
                  selected ? roleCardSelectedStyles : null,
                  pressed ? { opacity: 0.9 } : null,
                ]}
              >
                <View style={roleCardContentStyles}>
                  <View style={roleCardTextStyles}>
                    <Text
                      style={[roleCardTitleStyles, selected ? { color: colors.primaryDark } : null]}
                    >
                      {option.title}
                    </Text>
                    <Text style={roleCardCaptionStyles}>{option.caption}</Text>
                  </View>
                  {selected ? (
                    <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={formStyles}>
          <LabeledInput
            label="Full name"
            value={fullName}
            onChangeText={setFullName}
            placeholder="Your full name"
            autoComplete="name"
            returnKeyType="next"
          />
          <LabeledInput
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            returnKeyType="next"
          />
          {role === 'student' ? (
            <LabeledInput
              label="Major"
              value={major}
              onChangeText={setMajor}
              placeholder="e.g. Artificial Intelligence"
              returnKeyType="next"
            />
          ) : null}
          <LabeledInput
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 8 characters"
            secureTextEntry={!showPassword}
            onFocus={() => setPasswordFocused(true)}
            onBlur={() => {
              setPasswordFocused(false);
              setPasswordTouched(true);
            }}
            hint={
              passwordFocused || (passwordTouched && password.length < 8)
                ? 'Minimum 8 characters.'
                : undefined
            }
            endContent={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                hitSlop={8}
                onPress={() => setShowPassword((value) => !value)}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.muted}
                />
              </Pressable>
            }
            returnKeyType="next"
          />
          <LabeledInput
            label="Confirm password"
            value={confirm}
            onChangeText={setConfirm}
            placeholder="Repeat your password"
            secureTextEntry={!showConfirm}
            endContent={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showConfirm ? 'Hide password' : 'Show password'}
                hitSlop={8}
                onPress={() => setShowConfirm((value) => !value)}
              >
                <Ionicons
                  name={showConfirm ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.muted}
                />
              </Pressable>
            }
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
          />
          {role === 'tutor' ? (
            <SubjectMultiSelect
              label="Subjects you teach"
              value={subjects}
              onToggle={toggleSubject}
              onRemove={(subject) => setSubjects((current) => current.filter((item) => item !== subject))}
              hint="Pick at least one."
            />
          ) : null}

          {error ? (
            <View style={errorBoxStyles}>
              <Text style={errorTextStyles}>{error}</Text>
            </View>
          ) : null}

          <PrimaryButton
            label={role === 'tutor' ? 'Create tutor account' : 'Create account'}
            loading={submitting}
            onPress={handleSubmit}
            style={{ marginTop: spacing.sm }}
          />
        </View>

        <Text style={footerStyles}>
          Already have an account?{' '}
          <Link href="/(auth)/login" style={{ color: colors.primaryDark, fontWeight: '600' }}>
            Sign in
          </Link>
        </Text>

        {__DEV__ ? (
          <Text style={apiNoteStyles}>{`Registering against ${API_BASE}`}</Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const roleOptions: Array<{ role: UserRole; title: string; caption: string }> = [
  { role: 'student', title: 'Student / Mentee', caption: 'Find and book a tutor' },
  { role: 'tutor', title: 'Tutor / Mentor', caption: 'Manage requests and availability' },
];

const screenStyles: StyleProp<ViewStyle | TextStyle> = {
  flex: 1,
  backgroundColor: colors.background,
};

const contentStyles: StyleProp<ViewStyle | TextStyle> = {
  flexGrow: 1,
  justifyContent: 'center',
  padding: spacing.lg,
};

const brandStyles: StyleProp<ViewStyle | TextStyle> = {
  marginBottom: spacing.lg,
};

const titleStyles: StyleProp<ViewStyle | TextStyle> = {
  color: colors.text,
  fontFamily: fonts.heading,
  fontSize: 24,
  fontWeight: '700',
};

const subtitleStyles: StyleProp<ViewStyle | TextStyle> = {
  color: colors.muted,
  fontSize: 14,
  marginTop: spacing.xs,
};

const roleSwitchStyles: StyleProp<ViewStyle | TextStyle> = {
  flexDirection: 'row',
  gap: spacing.sm,
  marginBottom: spacing.lg,
};

/* One clean card: white surface, 16px radius, 16px padding, no shadow -
   the selected state only swaps the surface and border colors on that same
   card (no layered "double background"). The row stretches both cards to
   equal heights. */
const roleCardStyles: StyleProp<ViewStyle | TextStyle> = {
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: 16,
  borderWidth: 1,
  flex: 1,
  padding: spacing.md,
};

const roleCardSelectedStyles: StyleProp<ViewStyle | TextStyle> = {
  backgroundColor: colors.primarySoft,
  borderColor: colors.primary,
};

const roleCardContentStyles: StyleProp<ViewStyle | TextStyle> = {
  alignItems: 'center',
  flexDirection: 'row',
  gap: spacing.sm,
};

const roleCardTextStyles: StyleProp<ViewStyle | TextStyle> = {
  flex: 1,
  gap: 3,
};

const roleCardTitleStyles: StyleProp<TextStyle> = {
  color: colors.text,
  fontFamily: fonts.body,
  fontSize: 13,
  fontWeight: '700',
};

const roleCardCaptionStyles: StyleProp<TextStyle> = {
  color: colors.muted,
  fontFamily: fonts.body,
  fontSize: 11,
  lineHeight: 15,
};

const formStyles: StyleProp<ViewStyle | TextStyle> = {
  gap: spacing.md,
};

const errorBoxStyles: StyleProp<ViewStyle | TextStyle> = {
  backgroundColor: colors.dangerSoft,
  borderRadius: radii.md,
  borderColor: colors.danger,
  borderWidth: 1,
  padding: spacing.md,
};

const errorTextStyles: StyleProp<ViewStyle | TextStyle> = {
  color: colors.danger,
  fontSize: 13,
};

const footerStyles: StyleProp<ViewStyle | TextStyle> = {
  color: colors.muted,
  fontSize: 14,
  marginTop: spacing.lg,
  textAlign: 'center',
};

const apiNoteStyles: StyleProp<ViewStyle | TextStyle> = {
  color: colors.muted,
  fontSize: 11,
  marginTop: spacing.md,
  textAlign: 'center',
  opacity: 0.8,
};
