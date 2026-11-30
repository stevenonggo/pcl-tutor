import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp, signInAs, STUDENT, TUTOR } from './helpers';
import { writeDb } from '../lib/storage';

const apiTutors = [
  { id: 'river', full_name: 'River Chen', subjects: ['C'], open_modes_next_7d: ['Online'] },
  { id: 'casey', username: 'Casey Santos', bio: 'Programming support', subjects: ['C'], open_modes_next_7d: ['Offline'] },
];

const directoryResponse = () => Response.json({ tutors: apiTutors });
const workspaceResponse = (url) => {
  if (url.endsWith('/requests/')) return Response.json({ requests: [] });
  if (url.endsWith('/sessions/')) return Response.json({ sessions: [] });
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('shared tutor directory', () => {
  it('shows the same API tutors to two accounts with different browser records', async () => {
    const fetch = vi.fn((url) => workspaceResponse(url) ?? (url.endsWith('/tutors/casey/')
      ? Response.json({ ...apiTutors[1], slots: [] })
      : directoryResponse()));
    vi.stubGlobal('fetch', fetch);

    signInAs({ ...STUDENT, id: 'first', token: 'first-token' });
    writeDb({ tutors: [{ ...TUTOR, id: 'local-only' }] });
    const first = renderApp('/find');
    expect(await screen.findByRole('heading', { name: 'River Chen' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Casey Santos' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: TUTOR.name })).not.toBeInTheDocument();
    first.unmount();

    localStorage.clear();
    signInAs({ ...STUDENT, id: 'second', token: 'second-token' });
    renderApp('/find');
    expect(await screen.findByRole('heading', { name: 'River Chen' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Casey Santos' })).toBeVisible();
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/tutors/')).map(([url, init]) => [url, init.headers.Authorization])).toEqual([
      ['http://localhost:8000/api/tutors/', 'Bearer first-token'],
      ['http://localhost:8000/api/tutors/', 'Bearer second-token'],
    ]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.click(screen.getByRole('button', { name: 'Offline' }));
    expect(screen.queryByRole('heading', { name: 'River Chen' })).not.toBeInTheDocument();
    const card = screen.getByRole('heading', { name: 'Casey Santos' }).closest('article');
    await user.click(within(card).getByRole('link', { name: 'View tutor profile' }));
    expect(await screen.findByRole('heading', { name: 'Casey Santos' })).toBeVisible();
    expect(screen.getByText('Programming support')).toBeVisible();
  });

  it('shows a retry for a server failure, then loads fresh results', async () => {
    const directory = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(directoryResponse);
    vi.stubGlobal('fetch', vi.fn((url) => workspaceResponse(url) ?? directory()));
    signInAs({ ...STUDENT, id: 'student', token: 'access' });
    renderApp('/find');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load tutors.');
    expect(screen.queryByText('No tutors have registered yet.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'River Chen' })).toBeVisible();
  });

  it('refreshes a timed-out access token and reuses it', async () => {
    const fetch = vi.fn((url, init) => {
      if (url.endsWith('/token/refresh/')) return Response.json({ access: 'renewed' });
      if (init.headers.Authorization === 'Bearer renewed') return workspaceResponse(url) ?? directoryResponse();
      return new Response(null, { status: 401 });
    });
    vi.stubGlobal('fetch', fetch);
    signInAs({ ...STUDENT, id: 'student', token: 'expired', refreshToken: 'refresh' });
    renderApp('/find');
    expect(await screen.findByRole('heading', { name: 'River Chen' })).toBeVisible();
    await waitFor(() => expect(JSON.parse(localStorage.getItem('pcl-user-v7')).token).toBe('renewed'));
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/token/refresh/'))).toHaveLength(1);
  });

  it('saves a tutor’s subject changes to the shared profile', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ subjects: ['C'] }));
    vi.stubGlobal('fetch', fetch);
    signInAs({ ...TUTOR, id: 't1', token: 'tutor-token', subjects: [] });
    renderApp('/subjects');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'C', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Save subjects' }));

    expect(await screen.findByText('Subjects saved')).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('http://localhost:8000/api/profile/', expect.objectContaining({
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tutor-token' },
      body: JSON.stringify({ subjects: ['C'] }),
    }));
  });
});
