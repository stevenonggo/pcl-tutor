import { makeInitials } from './auth';
import { fetchWithSession } from './authApi';
import { modesFor } from './slots';
import { toTutor } from './tutorDirectoryApi';

const SESSION_EXPIRED = 'Your session expired. Sign in again to continue.';

async function request(session, path, { method = 'GET', body, signal } = {}) {
  if (!session?.token) throw new Error(SESSION_EXPIRED);
  let response;
  try {
    response = await fetchWithSession(path, {
      method,
      signal,
      ...(method === 'GET' ? { cache: 'no-store' } : {}),
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    }, session);
  } catch (cause) {
    throw new Error('Could not reach the tutor server. Try again.', { cause });
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const detail = data?.error || data?.detail || Object.values(data || {}).flat().find((value) => typeof value === 'string');
    const error = new Error(response.status === 401 ? SESSION_EXPIRED : detail || 'The tutor server could not complete this action. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export function slotsByDate(slots, { includeReserved = false } = {}) {
  const dates = {};
  for (const slot of slots) {
    if (includeReserved || !slot.reserved) (dates[slot.date] ??= []).push(slot);
  }
  return dates;
}

export function toWorkspaceBooking(booking, previous = {}) {
  const studentName = booking.student_name || previous.studentName || 'Student';
  const tutorName = booking.tutor_name || previous.tutorName || 'Tutor';
  const suggested = booking.status === 'Suggested';
  return {
    ...booking,
    studentId: String(booking.student),
    tutorId: String(booking.tutor),
    studentName,
    tutorName,
    studentInitials: makeInitials(studentName),
    status: booking.display_status || booking.status,
    date: (suggested && booking.suggested_date) || booking.date,
    time: (suggested && booking.suggested_time) || booking.time,
    message: booking.notes || '',
  };
}

export async function loadBookings(session, _key, signal) {
  const { requests } = await request(session, '/requests/', { signal });
  const { sessions } = await request(session, '/sessions/', { signal });
  const confirmedIds = new Set(sessions.map((item) => item.id));
  return {
    // Read pending first so a confirmation between the reads always lands in at least one list.
    requests: requests.filter((item) => !confirmedIds.has(item.id))
      .map((item) => toWorkspaceBooking(item)),
    sessions: sessions.map((item) => toWorkspaceBooking(item)),
  };
}

export async function loadTutorAvailability(session, range, signal) {
  const [start, end] = range.split('/');
  const data = await request(session, `/availability/?start=${start}&end=${end}`, { signal });
  if (data.start !== start || data.end !== end) {
    throw new Error('The tutor server does not support this calendar view yet.');
  }
  return data.slots;
}

export async function loadTutorDetail(session, id, signal) {
  const profile = await request(session, `/tutors/${encodeURIComponent(id)}/`, { signal });
  const availability = slotsByDate(profile.slots);
  return { tutor: { ...toTutor(profile), modes: modesFor(availability) }, availability };
}

export async function publishSlot(session, date, slot) {
  const { time, mode, location, duration } = slot;
  const data = await request(session, '/availability/', { method: 'POST', body: { date, time, mode, location, duration } });
  return data.slot;
}

export function deleteSlot(session, id) {
  return request(session, `/availability/${encodeURIComponent(id)}/`, { method: 'DELETE' });
}

export async function bookSession(session, booking) {
  const { tutorId, slotId, subject, topic, notes, date, time, mode, location, custom, clientToken } = booking;
  const body = { subject, topic, notes, client_token: clientToken };
  if (custom) Object.assign(body, { tutor: tutorId, custom, date, time, mode, location });
  else body.slot_id = slotId;
  const data = await request(session, '/sessions/', { method: 'POST', body });
  return data.booking;
}

export async function changeRequest(session, id, action, details) {
  const data = await request(session, `/sessions/${encodeURIComponent(id)}/actions/`, {
    method: 'POST', body: { action, ...details },
  });
  return data.booking;
}
