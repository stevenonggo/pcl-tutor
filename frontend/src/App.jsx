import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import FindTutorPage from './pages/FindTutorPage';
import SessionsPage from './pages/SessionsPage';
import ActivityPage from './pages/ActivityPage';
import RequestsPage from './pages/RequestsPage';
import AvailabilityPage from './pages/AvailabilityPage';
import SubjectsPage from './pages/SubjectsPage';
import StudyPlanPage from './pages/StudyPlanPage';
import ProfilePage from './pages/ProfilePage';
import TutorDetailPage from './pages/TutorDetailPage';
import FormPage from './pages/FormPage';
import NotFoundPage from './pages/NotFoundPage';
import AppShell from './components/AppShell';
import TutorDirectory from './components/TutorDirectory';
import WorkspaceStatus from './components/WorkspaceStatus';
import SettingsPage from './pages/SettingsPage';
import { accountExists, makeInitials, makeStudent, makeTutor, normalizeEmail, validateRegistration } from './lib/auth';
import { AuthApiError, fetchBecomeTutor, fetchLoginProfile, fetchPatchProfile, fetchProfile, fetchRegister, isStoredUser, profileToAccount } from './lib/authApi';
import { buildNotifications, tutorsWithModes, visibleRequestsFor } from './lib/selectors';
import { readDb, readJson, readSession, removeKey, STORAGE_KEYS, writeDb, writeJson } from './lib/storage';
import { slotKey } from './lib/slots';
import { addDaysISO, calendarDate, startOfWeekISO, todayISO } from './lib/dates';
import { bookSession, changeRequest, deleteSlot, loadBookings, loadTutorAvailability, publishSlot, slotsByDate, toWorkspaceBooking } from './lib/workspaceApi';
import useWorkspaceQuery from './lib/useWorkspaceQuery';

function ProtectedRoutes({ user, children }) {
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

// Human-readable sign-in failures, keyed by the AuthApiError kind.
const LOGIN_ERROR_MESSAGES = {
  credentials: 'That email or password is not correct.',
  network: 'Could not reach the PCL Tutor server. Check that the backend is running, then try again.',
  profile: 'Signed in, but the profile service is unavailable. Please sign in again.',
};

// Human-readable registration failures, keyed by the AuthApiError kind. The
// account is created on the backend and then signed in through the same
// /login/ + /profile/ pair, so late failures reuse the sign-in message shape.
const REGISTER_ERROR_MESSAGES = {
  duplicate: 'An account with that email already exists.',
  register: 'The server could not create the account. Please try again.',
  credentials: 'The account was created, but sign-in failed. Use the sign-in form to continue.',
  network: 'Could not reach the PCL Tutor server. Check that the backend is running, then try again.',
  profile: 'The account was created, but the profile service is unavailable. Use the sign-in form to continue.',
  provision: 'Your account was created, but profile setup could not be completed. You are signed in — finish it later in your profile.',
};

/**
 * Restore the signed-in user from storage. The stored user object
 * (pcl-user-v7) takes priority; the older session record (pcl-session-v1) is
 * migrated by looking the account up in the local database.
 */
function restoreStoredUser() {
  const stored = readJson(STORAGE_KEYS.legacyUser, null);
  if (isStoredUser(stored)) return stored;
  const legacy = readSession();
  if (legacy?.userId) {
    const db = readDb();
    const found = [...db.students, ...db.tutors].find((item) => item.id === legacy.userId);
    if (found) return found;
  }
  return null;
}

/**
 * Give a restored user record the full local account shape: missing ids come
 * from the account factories, and existing local identifiers (tutorId, ...)
 * are preserved so seeded requests and availability keep matching.
 */
function normalizeUserRecord(stored) {
  const base = stored.role === 'tutor'
    ? makeTutor({ name: stored.name || stored.username, email: stored.email, password: '', subjects: stored.subjects })
    : makeStudent({ name: stored.name || stored.username, email: stored.email, password: '', major: stored.major });
  return {
    ...base,
    ...stored,
    id: stored.id || base.id,
    tutorId: stored.tutorId || (stored.role === 'tutor' ? stored.id || base.tutorId : base.tutorId),
    role: stored.role,
  };
}

/**
 * Upsert an account into the local database, matched by id or (case-insensitive)
 * email. The backend-detected role is the source of truth: a role change moves
 * the record between the students and tutors collections.
 */
function upsertAccount(db, account) {
  const matched = [...db.students, ...db.tutors].find((item) => (
    item.id === account.id || normalizeEmail(item.email) === normalizeEmail(account.email)
  ));
  const collectionKey = account.role === 'tutor' ? 'tutors' : 'students';
  const otherKey = account.role === 'tutor' ? 'students' : 'tutors';
  const isMatch = (item) => item.id === matched?.id || normalizeEmail(item.email) === normalizeEmail(account.email);
  const { token: _token, refreshToken: _refreshToken, ...record } = { ...matched, ...account };
  return {
    ...db,
    [otherKey]: db[otherKey].filter((item) => !isMatch(item)),
    [collectionKey]: [
      ...db[collectionKey].filter((item) => !isMatch(item)),
      record,
    ],
  };
}

export default function App() {
  // Keep the web workspace's local sessions, requests, and availability here.
  const [db, setDb] = useState(readDb);
  const navigate = useNavigate();
  const location = useLocation();
  // The signed-in user, restored from storage on load (see restoreStoredUser).
  const [user, setUser] = useState(() => {
    const stored = restoreStoredUser();
    return stored?.token || import.meta.env.DEV ? stored : null;
  });
  const userId = user?.id;
  const onRefresh = useCallback((tokens, previousToken) => {
    setUser((current) => current && current.id === userId && current.token === previousToken ? { ...current, ...tokens } : current);
  }, [userId]);
  const session = useMemo(() => user?.token ? { id: userId, token: user.token, refreshToken: user.refreshToken, onRefresh } : null,
    [userId, user?.token, user?.refreshToken, onRefresh]);
  const [theme, setTheme] = useState(() => readJson(STORAGE_KEYS.theme, 'light'));
  const [collapsed, setCollapsed] = useState(() => readJson(STORAGE_KEYS.sidebar, false));
  // Non-fatal auth notices (e.g. tutor setup incomplete after registration).
  // Shown as a dismissible banner inside the app shell so the session survives.
  const [authWarning, setAuthWarning] = useState('');

  const tutors = useMemo(() => tutorsWithModes(db.tutors, db.availability), [db.tutors, db.availability]);
  const { pathname, search } = location;
  const params = new URLSearchParams(search);
  const formMode = params.get('mode');
  const selectedDate = calendarDate(params.get('date'));
  const selectCalendarDate = (date) => {
    params.set('date', date);
    navigate({ pathname, search: params.toString() }, { replace: true });
  };
  const bookings = useWorkspaceQuery(session, pathname === '/login' || pathname === '/settings' ? null : 'bookings', loadBookings, pathname);
  const availabilityPage = user?.role === 'tutor' && ['/', '/sessions', '/availability'].includes(pathname);
  const rangeStart = pathname === '/' ? todayISO() : startOfWeekISO(selectedDate);
  const rangeEnd = addDaysISO(rangeStart, pathname === '/' ? 4 : 6);
  const tutorSchedule = useWorkspaceQuery(session, availabilityPage ? `${rangeStart}/${rangeEnd}` : null, loadTutorAvailability, pathname);
  const availability = session ? { [user.id]: slotsByDate(tutorSchedule.data || [], { includeReserved: true }) } : db.availability;
  const sessions = session ? bookings.data?.sessions || [] : db.sessions;
  const visibleRequests = session ? bookings.data?.requests || [] : visibleRequestsFor(user, db.requests);
  const notifications = buildNotifications(user, sessions, visibleRequests);

  useEffect(() => {
    writeDb(db);
  }, [db]);

  // Persist the signed-in user on both session keys so a reload restores the
  // session; signing out clears both.
  useEffect(() => {
    if (user) {
      writeJson(STORAGE_KEYS.legacyUser, user);
      writeJson(STORAGE_KEYS.session, { userId: user.id });
    } else {
      removeKey(STORAGE_KEYS.legacyUser);
      removeKey(STORAGE_KEYS.session);
    }
  }, [user]);

  // A restored user may not have a local record yet (fresh database): make
  // sure one exists so the pages and selectors that read the database work.
  useEffect(() => {
    if (!user) return;
    const record = normalizeUserRecord(user);
    setDb((current) => upsertAccount(current, record));
    if (record.id !== user.id) setUser(record);
    // Mount-time migration only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeJson(STORAGE_KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    writeJson(STORAGE_KEYS.sidebar, collapsed);
  }, [collapsed]);

  // Sign-in for both roles goes through the existing REST endpoints; the
  // backend profile is the source of truth for the account's real role.
  const login = async ({ email, password }) => {
    setAuthWarning('');
    try {
      const account = profileToAccount(await fetchLoginProfile(email, password));
      setDb((current) => upsertAccount(current, account));
      setUser(account);
      return { ok: true, user: account };
    } catch (error) {
      const message = error instanceof AuthApiError
        ? LOGIN_ERROR_MESSAGES[error.kind]
        : 'Sign-in failed. Please try again.';
      return { ok: false, error: message };
    }
  };

  // Registration runs on the backend: the account is created with
  // POST /register/ (username/email/password only — the endpoint does not
  // accept role, major, or subjects), then signed in through the same
  // /login/ + /profile/ pair the sign-in form uses, so the stored account
  // carries a JWT exactly like a normal sign-in.
  const register = async ({ role, name, email, password, major, subjects }) => {
    const error = validateRegistration({ role, name, email, password, major, subjects });
    if (error) return { ok: false, error };
    if (accountExists(db, email)) {
      return { ok: false, error: 'An account with that email already exists.' };
    }

    // 1) Create the account on the backend, then sign in through the same
    //    /login/ + /profile/ pair the sign-in form uses, so the stored account
    //    carries a JWT exactly like a normal sign-in.
    let account;
    try {
      await fetchRegister(email, password);
      account = profileToAccount(await fetchLoginProfile(email, password));
    } catch (apiError) {
      const message = apiError instanceof AuthApiError
        ? REGISTER_ERROR_MESSAGES[apiError.kind]
        : 'Registration failed. Please try again.';
      return { ok: false, error: message };
    }

    // 2) Persist the profile details the register endpoint does not accept:
    //    PATCH /profile/ (full_name always; major when given; subjects only
    //    for tutors) + POST /profile/become-tutor/ for tutor signups (409 =
    //    already a tutor: success), then re-fetch the profile so the local
    //    account reflects what the backend now stores. A provisioning
    //    failure does NOT lose the created account: the user stays signed in
    //    and the failure surfaces as a dismissible banner instead.
    try {
      const fields = { full_name: String(name || '').trim() };
      if (String(major || '').trim()) fields.major = String(major).trim();
      if (role === 'tutor') fields.subjects = subjects;
      await fetchPatchProfile(account.token, fields);
      if (role === 'tutor') await fetchBecomeTutor(account.token);
      const refetched = { ...(await fetchProfile(account.token)), _access: account.token, _refresh: account.refreshToken };
      account = profileToAccount(refetched);
    } catch (apiError) {
      setAuthWarning(apiError instanceof AuthApiError && REGISTER_ERROR_MESSAGES[apiError.kind]
        ? REGISTER_ERROR_MESSAGES[apiError.kind]
        : REGISTER_ERROR_MESSAGES.provision);
    }

    setDb((current) => upsertAccount(current, account));
    setUser(account);
    return { ok: true, user: account };
  };

  const logout = () => {
    setAuthWarning('');
    setUser(null);
  };

  const updateUser = (patch) => {
    if (!user) return;
    const next = { ...user, ...patch };
    const renamed = Boolean(patch.name && patch.name !== user.name);

    setDb((current) => {
      const collectionKey = user.role === 'student' ? 'students' : 'tutors';
      const collection = current[collectionKey].map((item) => (
        item.id === user.id ? { ...item, ...patch } : item
      ));
      let sessions = current.sessions;
      let requests = current.requests;

      if (renamed && user.role === 'student') {
        sessions = sessions.map((sessionItem) => (
          sessionItem.studentId === user.id || (!sessionItem.studentId && sessionItem.studentName === user.name)
            ? { ...sessionItem, studentName: patch.name }
            : sessionItem
        ));
        requests = requests.map((request) => (
          request.studentId === user.id || (!request.studentId && request.studentName === user.name)
            ? { ...request, studentName: patch.name, studentInitials: next.initials }
            : request
        ));
      }

      if (renamed && user.role === 'tutor') {
        sessions = sessions.map((sessionItem) => (
          sessionItem.tutorId === user.tutorId || sessionItem.tutorId === user.id
            ? { ...sessionItem, tutorName: patch.name }
            : sessionItem
        ));
        requests = requests.map((request) => (
          request.tutorId === user.tutorId || request.tutorId === user.id
            ? { ...request, tutorName: patch.name }
            : request
        ));
      }

      return { ...current, [collectionKey]: collection, sessions, requests };
    });

    // The user object is app state now, so profile edits must land in both
    // the database record and the in-memory user (initials follow renames).
    setUser((current) => (
      current?.id === user.id
        ? { ...current, ...patch, initials: patch.name ? makeInitials(patch.name) : current.initials }
        : current
    ));
  };

  const saveProfile = async (patch) => {
    if (!user?.token && !import.meta.env.DEV) {
      throw new AuthApiError('expired', 'Sign in again to save changes.');
    }
    if (user?.token) {
      const fields = {};
      if (patch.name !== undefined) fields.full_name = patch.name.trim();
      if (patch.major !== undefined) fields.major = patch.major.trim();
      if (patch.semester !== undefined) fields.semester = String(patch.semester);
      if (patch.bio !== undefined) fields.bio = patch.bio.trim();
      if (patch.subjects !== undefined) fields.subjects = patch.subjects;
      await fetchPatchProfile(user.token, fields, { refreshToken: user.refreshToken, onRefresh });
    }
    updateUser(patch.name === undefined ? patch : { ...patch, initials: makeInitials(patch.name) });
  };

  // Record both sides of a booking in this browser's workspace.
  const createSession = (payload) => {
    if (session) {
      return bookSession(session, payload).then((booking) => {
        applyBooking(booking, { studentName: user.name, tutorName: payload.tutorName });
        return booking;
      });
    }
    if (!user) return null;
    const stamp = Date.now();
    const sessionId = `s${stamp}`;
    const requestId = `r${stamp}`;
    const request = {
      id: requestId,
      sessionId,
      tutorId: payload.tutorId,
      tutorName: payload.tutorName,
      studentId: user.id,
      studentName: user.name,
      studentInitials: user.initials,
      subject: payload.subject,
      topic: payload.topic,
      date: payload.date,
      time: payload.time,
      mode: payload.mode,
      location: payload.location || '',
      status: 'Pending',
      custom: payload.custom,
      message: payload.notes || 'Student requested support.',
    };
    const sessionRecord = {
      ...payload,
      id: sessionId,
      studentId: user.id,
      studentName: user.name,
      status: 'Pending',
    };
    setDb((current) => ({
      ...current,
      sessions: [sessionRecord, ...current.sessions],
      requests: [request, ...current.requests],
    }));
    return request;
  };

  // Tutor decisions update the request and its matching session together.
  const requestAction = (id, action, details = {}) => {
    if (session) {
      const command = {
        confirmed: 'confirm',
        suggested: 'suggest',
        rejected: user.role === 'tutor' ? 'decline' : 'cancel',
      }[action];
      return changeRequest(session, id, command, details).then((booking) => {
        applyBooking(booking, visibleRequests.find((request) => request.id === id));
      }).catch((error) => {
        if (error.status === 404 || error.status === 409) bookings.reload();
        throw error;
      });
    }
    setDb((current) => {
      const matched = current.requests.find((item) => item.id === id);
      if (!matched) return current;

      const nextRequestStatus = action === 'confirmed' ? 'Confirmed' : action === 'rejected' ? 'Rejected' : 'Suggested';
      const nextSessionStatus = action === 'confirmed' ? 'Confirmed' : action === 'rejected' ? 'Cancelled' : 'Pending';

      const schedule = {};
      ['date', 'time', 'alternative'].forEach((field) => {
        if (details[field] !== undefined) schedule[field] = details[field];
      });
      const suggestion = details.suggestion ? { suggestion: details.suggestion } : {};

      return {
        ...current,
        requests: current.requests.map((item) => (
          item.id === id ? { ...item, status: nextRequestStatus, ...schedule, ...suggestion } : item
        )),
        sessions: current.sessions.map((sessionItem) => (
          sessionItem.id === matched.sessionId
            ? { ...sessionItem, status: nextSessionStatus, ...schedule }
            : sessionItem
        )),
      };
    });
  };

  const applyBooking = (booking, previous) => {
    const item = toWorkspaceBooking(booking, previous);
    bookings.update((current) => {
      const nextRequests = current.requests.filter((request) => request.id !== item.id);
      const nextSessions = current.sessions.filter((stored) => stored.id !== item.id);
      if (item.status === 'Confirmed') {
        nextSessions.push(item);
        nextSessions.sort((first, second) => `${first.date} ${first.time}`.localeCompare(`${second.date} ${second.time}`));
      } else {
        nextRequests.unshift(item);
      }
      return { requests: nextRequests, sessions: nextSessions };
    });
    bookings.reload();
    if (availabilityPage) tutorSchedule.reload();
  };

  // Slots are stored as objects so a published in-person hour keeps its mode and
  // meeting place all the way to the booking form.
  const addAvailability = (tutorId, date, slot) => {
    if (session) {
      return publishSlot(session, date, slot).then((published) => {
        if (published.date >= rangeStart && published.date <= rangeEnd) {
          tutorSchedule.update((current) => [...current.filter((item) => item.id !== published.id), published]);
        }
        if (availabilityPage) tutorSchedule.reload();
      });
    }
    setDb((current) => {
      const existing = current.availability?.[tutorId]?.[date] || [];
      if (existing.some((item) => slotKey(item) === slotKey(slot))) return current;
      return {
        ...current,
        availability: {
          ...current.availability,
          [tutorId]: {
            ...(current.availability?.[tutorId] || {}),
            [date]: [...existing, slot].sort((a, b) => a.time.localeCompare(b.time)),
          },
        },
      };
    });
  };

  const removeAvailability = (tutorId, date, slot) => {
    if (session) {
      return deleteSlot(session, slot.id).then(() => {
        tutorSchedule.update((current) => current.filter((item) => item.id !== slot.id));
        tutorSchedule.reload();
      }).catch((error) => {
        if (error.status === 404 || error.status === 409) tutorSchedule.reload();
        throw error;
      });
    }
    setDb((current) => ({
      ...current,
      availability: {
        ...current.availability,
        [tutorId]: {
          ...(current.availability?.[tutorId] || {}),
          [date]: (current.availability?.[tutorId]?.[date] || []).filter((item) => slotKey(item) !== slotKey(slot)),
        },
      },
    }));
  };

  const renderDirectory = (children) => (
    <TutorDirectory key={location.pathname} user={user} localTutors={tutors} onRefresh={onRefresh} onSignIn={logout}>
      {children}
    </TutorDirectory>
  );
  const renderBooking = (bookingTutors) => (
    <FormPage key={search} user={user} session={session} requests={visibleRequests} tutors={bookingTutors} availability={availability} onCreateSession={createSession} onAddAvailability={addAvailability} onRequestAction={requestAction} />
  );
  const bookingNeedsDirectory = user?.role === 'student' && formMode !== 'review';
  const bookingIsDecision = formMode === 'review' || formMode === 'suggest';
  const renderWithBookings = (content) => (
    <>
      <WorkspaceStatus query={bookings} label="requests and sessions" />
      {(!session || bookings.data) && content}
    </>
  );

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage onLogin={login} onRegister={register} />} />
      {/* The settings page is standalone (no main-app chrome around it) but still requires sign-in. */}
      <Route path="/settings" element={user ? <SettingsPage theme={theme} setTheme={setTheme} /> : <Navigate to="/login" replace />} />
      <Route
        path="*"
        element={(
          <ProtectedRoutes user={user}>
            <AppShell
              user={user}
              notifications={notifications}
              collapsed={collapsed}
              setCollapsed={setCollapsed}
              onOpenSettings={() => navigate('/settings')}
              onLogout={logout}
              authWarning={authWarning}
              onDismissAuthWarning={() => setAuthWarning('')}
            >
              <Routes>
                <Route path="/" element={<DashboardPage user={user} sessions={sessions} requests={visibleRequests} tutors={tutors} availability={availability} bookingsQuery={bookings} availabilityQuery={tutorSchedule} />} />
                <Route path="/find" element={renderDirectory((directory) => <FindTutorPage tutors={directory} />)} />
                <Route path="/sessions" element={renderWithBookings(<SessionsPage user={user} sessions={sessions} requests={visibleRequests} availability={availability} availabilityQuery={tutorSchedule} selectedDate={selectedDate} onDateChange={selectCalendarDate} />)} />
                <Route path="/activity" element={renderWithBookings(<ActivityPage notifications={notifications} />)} />
                <Route path="/notifications" element={renderWithBookings(<ActivityPage notifications={notifications} notificationsOnly />)} />
                <Route path="/requests" element={renderWithBookings(<RequestsPage user={user} requests={session ? [...visibleRequests, ...sessions] : visibleRequests} onRequestAction={requestAction} />)} />
                <Route path="/availability" element={<AvailabilityPage user={user} tutors={tutors} availability={availability} availabilityQuery={tutorSchedule} selectedDate={selectedDate} onDateChange={selectCalendarDate} onAddAvailability={addAvailability} onRemoveAvailability={removeAvailability} />} />
                <Route path="/subjects" element={<SubjectsPage user={user} onUpdateTutor={saveProfile} />} />
                <Route path="/study-plan" element={<StudyPlanPage renderDirectory={renderDirectory} />} />
                <Route path="/profile" element={<ProfilePage key={user?.id} user={user} onSave={saveProfile} />} />
                <Route path="/tutor/:id" element={<TutorDetailPage key={pathname} user={user} session={session} tutors={tutors} availability={availability} />} />
                <Route path="/booking" element={bookingNeedsDirectory ? renderDirectory(renderBooking) : bookingIsDecision ? renderWithBookings(renderBooking(tutors)) : renderBooking(tutors)} />
                <Route path="/form" element={<Navigate to="/booking" replace />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </AppShell>
          </ProtectedRoutes>
        )}
      />
    </Routes>
  );
}
