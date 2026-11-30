import { accentFor, makeInitials } from './auth';
import { fetchWithSession } from './authApi';

export class DirectorySessionExpired extends Error {}

export async function fetchTutorDirectory({ token, refreshToken, signal, onRefresh }) {
  const response = await fetchWithSession('/tutors/', {
    cache: 'no-store',
    signal,
  }, { token, refreshToken, onRefresh });
  if (response.status === 401) throw new DirectorySessionExpired();
  if (!response.ok) throw new Error('Could not load tutors.');
  const { tutors } = await response.json();
  return tutors.map((tutor) => {
    const name = tutor.full_name?.trim() || tutor.username || 'PCL Tutor';
    return {
      id: String(tutor.id),
      tutorId: String(tutor.id),
      name,
      initials: makeInitials(name),
      accent: tutor.accent || accentFor(name),
      major: tutor.major || 'Not set',
      semester: tutor.semester || '—',
      subjects: tutor.subjects || [],
      about: tutor.bio || '',
      rating: tutor.rating ?? 0,
      sessions: tutor.sessions_count ?? 0,
      modes: tutor.open_modes_next_7d || [],
    };
  });
}
