import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addDaysISO, formatShort, todayISO } from '../lib/dates';
import { readDb } from '../lib/storage';
import { confirmDialog, renderApp, signInAs, STUDENT, TUTOR } from './helpers';

const tutor = { id: 'shared-tutor', full_name: 'Daniel Hartono', subjects: ['C'] };
const student = { id: 'shared-student', name: 'Nathan Andrew' };
const tutorLink = `/booking?tutor=${tutor.id}`;
const today = todayISO();

function fakeWorkspace() {
  const slots = [];
  const bookings = [];
  const sent = [];
  const workspace = { slots, bookings, sent, loseBookingResponse: false, failAvailability: false };

  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const body = init.body && JSON.parse(init.body);
    const isTutor = init.headers?.Authorization === 'Bearer tutor-token';
    const reply = (value, status = 200) => Response.json(value, { status });

    if (pathname === '/api/tutors/') return reply({ tutors: [tutor] });
    if (pathname === `/api/tutors/${tutor.id}/`) return reply({ ...tutor, slots });
    if (pathname === '/api/availability/' && init.method === 'POST') {
      if (workspace.failAvailability) return reply({ error: 'Slot publishing is temporarily unavailable.' }, 503);
      const slot = { ...body, id: `slot-${slots.length + 1}`, reserved: false };
      slots.push(slot);
      return reply({ slot }, 201);
    }
    if (pathname === '/api/availability/') {
      const start = searchParams.get('start');
      const end = searchParams.get('end');
      return reply({ start, end, slots: slots.filter((slot) => slot.date >= start && slot.date <= end) });
    }
    if (pathname.startsWith('/api/availability/') && init.method === 'DELETE') {
      slots.splice(slots.findIndex((item) => pathname === `/api/availability/${item.id}/`), 1);
      return new Response(null, { status: 204 });
    }
    if (pathname === '/api/requests/') return reply({ requests: bookings.filter((item) => item.status !== 'Confirmed') });
    if (pathname === '/api/sessions/' && init.method === 'POST') {
      sent.push(body);
      const previous = bookings.find((item) => item.client_token === body.client_token);
      if (previous) return reply({ booking: previous });
      const slot = slots.find((item) => item.id === body.slot_id);
      const booking = {
        ...body, date: slot?.date ?? body.date, time: slot?.time ?? body.time,
        location: slot?.location ?? body.location, mode: slot?.mode ?? body.mode,
        id: `booking-${bookings.length + 1}`, status: 'Pending',
        student: student.id, student_name: student.name, tutor: tutor.id, tutor_name: tutor.full_name,
      };
      if (slot) slot.reserved = true;
      bookings.push(booking);
      if (workspace.loseBookingResponse) {
        workspace.loseBookingResponse = false;
        throw new TypeError('Connection lost');
      }
      return reply({ booking }, 201);
    }
    if (pathname === '/api/sessions/') return reply({ sessions: bookings.filter((item) => item.status === 'Confirmed') });
    const action = pathname.match(/^\/api\/sessions\/([^/]+)\/actions\/$/);
    if (action) {
      const booking = bookings.find((item) => item.id === action[1]);
      sent.push({ id: action[1], ...body });
      if (body.action === 'suggest') {
        Object.assign(booking, { status: 'Suggested', suggested_date: body.date, suggested_time: body.time, suggestion: body.suggestion, alternative: body.alternative });
      } else if (body.action === 'confirm') {
        Object.assign(booking, { status: 'Confirmed', date: body.date || booking.date, time: body.time || booking.time });
      } else {
        booking.status = 'Cancelled';
        booking.display_status = isTutor ? 'Rejected' : 'Cancelled';
      }
      return reply({ booking });
    }
    throw new Error(`Unexpected workspace request: ${pathname}`);
  }));
  return workspace;
}

function openAs(role, path) {
  localStorage.clear();
  if (role === 'tutor') {
    signInAs({ ...TUTOR, id: tutor.id, tutorId: tutor.id, token: 'tutor-token' });
  } else {
    signInAs({ ...STUDENT, ...student, token: 'student-token' });
  }
  return renderApp(path);
}

async function prepareRequest(user, topic) {
  await user.type(await screen.findByLabelText(/^topic$/i), topic);
  await user.click(screen.getByRole('button', { name: /submit request/i }));
  expect(await screen.findByRole('dialog')).toHaveTextContent(topic);
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('publishes availability and shares a slot booking and its confirmation across browsers', async () => {
  const api = fakeWorkspace();
  const user = userEvent.setup();
  const publisher = openAs('tutor', '/availability');
  await user.click(screen.getByRole('button', { name: 'Offline' }));
  await user.type(screen.getByLabelText(/meeting room/i), 'Library B');
  await user.click(screen.getByRole('button', { name: /publish availability/i }));
  expect(await screen.findByText(/published 09:00/i)).toBeVisible();
  expect(api.slots).toHaveLength(1);
  expect(readDb().availability).toEqual({});
  publisher.unmount();

  const learner = openAs('student', '/find');
  await user.click(await screen.findByRole('link', { name: /view tutor profile/i }));
  await user.click(await screen.findByRole('link', { name: /09:00.*Library B/i }));
  expect(await screen.findByText(/this published slot is/i)).toHaveTextContent('Library B');
  await prepareRequest(user, 'Shared slot booking');
  api.loseBookingResponse = true;
  await confirmDialog(user, /send request/i);
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(/could not reach/i);
  await confirmDialog(user, /send request/i);
  expect(await screen.findByText(/you're on the tutor's radar/i)).toBeVisible();
  expect(api.bookings).toHaveLength(1);
  expect(api.sent[1].client_token).toBe(api.sent[0].client_token);
  expect(api.sent[0]).toMatchObject({ slot_id: api.slots[0].id, subject: 'C' });
  expect(readDb().requests).toEqual([]);
  await user.click(screen.getByRole('link', { name: 'My Sessions' }));
  expect(await screen.findByText(/no sessions yet/i)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Open request' })).toHaveLength(1);
  learner.unmount();

  const teacher = openAs('tutor', '/requests');
  expect(await screen.findByRole('heading', { name: student.name })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Accept' }));
  expect(await screen.findByText('Confirmed')).toBeVisible();
  teacher.unmount();

  openAs('student', '/sessions');
  expect(await screen.findByText('Shared slot booking')).toBeVisible();
  expect(screen.getByText(`C · ${tutor.full_name}`)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Open session' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Open request' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Open notifications' }));
  expect(within(screen.getByRole('dialog', { name: 'Notifications' })).getByText('Session confirmed')).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Go to activity' }));
  expect(await screen.findByText('Session confirmed')).toBeVisible();
});

it('shares custom requests and suggested dates, then opens the confirmed date in the calendar', async () => {
  const api = fakeWorkspace();
  const user = userEvent.setup();
  const learner = openAs('student', `${tutorLink}&custom=1`);
  await user.click(await screen.findByRole('radio', { name: '11:00' }));
  await prepareRequest(user, 'Custom study request');
  await confirmDialog(user, /send request/i);
  expect(await screen.findByText(/you're on the tutor's radar/i)).toBeVisible();
  expect(api.sent[0]).toMatchObject({ tutor: tutor.id, custom: true, date: today, time: '11:00' });
  learner.unmount();

  const teacher = openAs('tutor', '/requests');
  await user.click(await screen.findByRole('button', { name: 'Suggest time' }));
  const suggestedDate = addDaysISO(today, 9);
  fireEvent.change(await screen.findByLabelText(/^date$/i), { target: { value: suggestedDate } });
  fireEvent.change(screen.getByLabelText(/^time$/i), { target: { value: '15:45' } });
  await user.type(screen.getByLabelText('Message'), 'I can meet then.');
  await user.click(screen.getByRole('button', { name: 'Send suggestion' }));
  await confirmDialog(user, 'Send suggestion');
  expect(await screen.findByText(/student now has your proposed time/i)).toBeVisible();
  teacher.unmount();

  openAs('student', '/requests');
  await user.click(await screen.findByRole('button', { name: 'Review suggestion' }));
  expect(await screen.findByText(`Suggested: ${suggestedDate} · 15:45`)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Accept new time' }));
  await confirmDialog(user, 'Accept new time');
  await user.click(await screen.findByRole('link', { name: 'My Sessions' }));
  await user.click(await screen.findByRole('link', { name: 'View on calendar' }));
  const agenda = within(document.querySelector('.agenda-panel'));
  expect(agenda.getByRole('heading', { level: 3 })).toHaveTextContent(formatShort(suggestedDate));
  expect(agenda.getByText('15:45')).toBeVisible();
  expect(api.sent.at(-1)).toMatchObject({ action: 'confirm', date: suggestedDate, time: '15:45' });
});

it('handles availability errors and uses the API to remove and restore a slot', async () => {
  const api = fakeWorkspace();
  const user = userEvent.setup();
  openAs('tutor', '/availability');
  const form = within(document.querySelector('.availability-create-card'));
  api.failAvailability = true;
  await user.click(form.getByRole('button', { name: /publish availability/i }));
  expect(await form.findByRole('alert')).toHaveTextContent('Slot publishing is temporarily unavailable.');
  expect(form.queryByRole('status')).not.toBeInTheDocument();
  api.failAvailability = false;
  await user.click(form.getByRole('button', { name: /publish availability/i }));
  await user.click(await screen.findByRole('button', { name: 'Remove 09:00 Online slot' }));
  await confirmDialog(user, 'Remove slot');
  expect(await screen.findByText(/removed the 09:00 online slot/i)).toBeVisible();
  expect(api.slots).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByText(/restored the 09:00 online slot/i)).toBeVisible();
  expect(api.slots).toHaveLength(1);
});

it('keeps a tutor decline and student cancellation in request history and off the calendar', async () => {
  const api = fakeWorkspace();
  const user = userEvent.setup();
  const shared = {
    date: today, time: '10:00', mode: 'Online', subject: 'C',
    student: student.id, student_name: student.name, tutor: tutor.id, tutor_name: tutor.full_name,
  };
  api.bookings.push(
    { ...shared, id: 'decline', status: 'Pending', topic: 'Decline this tutoring request' },
    { ...shared, id: 'cancel', status: 'Suggested', topic: 'Cancel this tutoring request', suggested_date: today, suggested_time: '14:00' },
  );

  const teacher = openAs('tutor', '/requests');
  await user.click(await screen.findByRole('button', { name: 'Decline' }));
  await confirmDialog(user, 'Decline request');
  expect(await screen.findByText('Rejected')).toBeVisible();
  teacher.unmount();

  openAs('student', '/requests');
  expect(await screen.findByText('Rejected')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cancel request' }));
  await confirmDialog(user, 'Cancel request');
  expect(await screen.findByText('Cancelled')).toBeVisible();
  expect(api.sent.map((item) => item.action)).toEqual(['decline', 'cancel']);
  await user.click(screen.getByRole('link', { name: 'My Sessions' }));
  expect(await screen.findByText('No sessions yet.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open request' })).not.toBeInTheDocument();
});
