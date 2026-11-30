import React, { useEffect, useState } from 'react';
import { DirectorySessionExpired, fetchTutorDirectory } from '../lib/tutorDirectoryApi';

export default function TutorDirectory({ user, localTutors, onRefresh, onSignIn, children }) {
  const { token, refreshToken } = user;
  const [directory, setDirectory] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetchTutorDirectory({ token, refreshToken, signal, onRefresh })
      .then((tutors) => { if (!signal.aborted) setDirectory(tutors); })
      .catch((reason) => { if (!signal.aborted) setError(reason); });
    return () => controller.abort();
  }, [token, refreshToken, attempt, onRefresh]);

  if (!token && import.meta.env.DEV) return children(localTutors);
  if (!token || error instanceof DirectorySessionExpired) {
    return <div className="empty-state large" role="alert"><strong>Sign in to load tutors.</strong><button type="button" className="ghost-button" onClick={onSignIn}>Sign in again</button></div>;
  }
  if (error) {
    return <div className="empty-state large" role="alert"><strong>Could not load tutors.</strong><span>Check your connection and try again.</span><button type="button" className="ghost-button" onClick={() => { setError(null); setDirectory(null); setAttempt((previous) => previous + 1); }}>Try again</button></div>;
  }
  if (!directory) return <div className="empty-state large" role="status">Loading tutors…</div>;
  return children(directory);
}
