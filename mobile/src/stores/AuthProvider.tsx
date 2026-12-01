import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  becomeTutor as becomeTutorRequest,
  clearAiCredentials,
  getProfile,
  login,
  register,
  updateProfile as patchProfile,
} from '@/lib/api';
import { clearAiConfig } from '@/lib/aiConfig';
import { clearTokens, loadStoredTokens, storeTokens } from '@/lib/tokens';
import type {
  ApiUser,
  Profile,
  ProfileUpdatePayload,
  RegisterPayload,
  RegisterSetup,
} from '@/lib/types';

export type AuthStatus = 'restoring' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: ApiUser | null;
  profile: Profile | null;
  signIn: (username: string, password: string) => Promise<void>;
  /**
   * Register and sign in. With a `setup` argument the selected role and the
   * role-specific fields are applied after sign-in (see RegisterSetup).
   */
  signUp: (payload: RegisterPayload, setup?: RegisterSetup) => Promise<void>;
  signOut: () => void;
  refreshProfile: () => Promise<Profile>;
  updateProfile: (payload: ProfileUpdatePayload) => Promise<Profile>;
  becomeTutor: () => Promise<Profile>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function userFromProfile(profile: Profile): ApiUser {
  return { id: profile.id, username: profile.username, email: profile.email };
}

/**
 * Global authentication state.
 *
 * On mount, tokens persisted in SecureStore are restored and validated via
 * GET /api/profile/ (which also returns the role and tutor fields).
 * Sign-in stores the SimpleJWT token pair and loads the full profile;
 * sign-out wipes the stored tokens. Route groups read `status` to gate their
 * content (see app/(auth)/_layout.tsx and app/(tabs)/_layout.tsx).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('restoring');
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const tokens = await loadStoredTokens();
      if (!tokens) {
        if (!cancelled) {
          setStatus('unauthenticated');
        }
        return;
      }
      try {
        const nextProfile = await getProfile();
        if (!cancelled) {
          setProfile(nextProfile);
          setStatus('authenticated');
        }
      } catch {
        // Expired or rejected session: forget everything and start fresh.
        clearTokens();
        if (!cancelled) {
          setStatus('unauthenticated');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    try {
      const tokens = await login({ username, password });
      storeTokens(tokens);
      const nextProfile = await getProfile();
      setProfile(nextProfile);
      setStatus('authenticated');
    } catch (error) {
      // Keep the device consistent: failed sign-in must not leave tokens behind.
      clearTokens();
      setProfile(null);
      throw error;
    }
  }, []);

  const signOut = useCallback(() => {
    // The API key is account-scoped and lives on the server, so it must
    // be cleared here too - otherwise it would survive the session and
    // the next login on this device (possibly a different account)
    // would keep reusing it. The request needs a still-valid JWT, so it
    // is fired before clearTokens below; it is capped so signing out
    // never hangs when offline, and a request that loses the race just
    // answers 401 harmlessly.
    const deletePromise = clearAiCredentials().catch(() => {});
    void Promise.race([
      deletePromise,
      new Promise((resolve) => {
        setTimeout(resolve, 2500);
      }),
    ]).then(() => {
      clearTokens();
      // The local AI config (provider/endpoint/model) belongs to the
      // signed-in account: a fresh login must start from defaults and
      // re-submit instead of reusing the previous user's model settings.
      void clearAiConfig();
      setProfile(null);
      setStatus('unauthenticated');
    });
  }, []);

  const refreshProfile = useCallback(async () => {
    const nextProfile = await getProfile();
    setProfile(nextProfile);
    return nextProfile;
  }, []);

  const updateProfile = useCallback(async (payload: ProfileUpdatePayload) => {
    const nextProfile = await patchProfile(payload);
    setProfile((current) =>
      current
        ? { ...current, ...nextProfile, email: nextProfile.email || current.email }
        : nextProfile,
    );
    return nextProfile;
  }, []);

  const becomeTutor = useCallback(async () => {
    await becomeTutorRequest();
    const nextProfile = await getProfile();
    setProfile(nextProfile);
    return nextProfile;
  }, []);

  const signUp = useCallback(
    async (payload: RegisterPayload, setup?: RegisterSetup) => {
      // A brand-new account never inherits the local AI config (provider /
      // endpoint / model) left behind by a previous session - it starts from
      // defaults and submits its own key and model.
      void clearAiConfig();
      // The register endpoint does not return tokens, so registration is
      // followed by an immediate sign-in with the same credentials.
      await register(payload);
      await signIn(payload.username, payload.password);

      if (!setup) {
        return;
      }

      // The backend creates every account as a student. Complete the chosen
      // role setup after sign-in: promote tutors, then save the role-specific
      // profile fields. If this part fails the session stays signed in and the
      // profile screen offers the same setup controls to finish it.
      try {
        if (setup.role === 'tutor') {
          await becomeTutor();
        }
        const patch: ProfileUpdatePayload = {};
        if (setup.fullName?.trim()) {
          patch.full_name = setup.fullName.trim();
        }
        if (setup.role === 'student' && setup.major?.trim()) {
          patch.major = setup.major.trim();
        }
        if (setup.role === 'tutor' && (setup.subjects?.length ?? 0) > 0) {
          patch.subjects = setup.subjects;
        }
        if (Object.keys(patch).length > 0) {
          await updateProfile(patch);
        }
      } catch (error) {
        console.warn('Registration finished, but the role setup failed:', error);
      }
    },
    [signIn, becomeTutor, updateProfile],
  );

  const value = useMemo(
    () => ({
      status,
      user: profile ? userFromProfile(profile) : null,
      profile,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      updateProfile,
      becomeTutor,
    }),
    [status, profile, signIn, signUp, signOut, refreshProfile, updateProfile, becomeTutor],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Access the global auth state. Must be used inside an AuthProvider. */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
