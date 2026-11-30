import { useCallback, useEffect, useRef, useState } from 'react';

export default function useWorkspaceQuery(session, key, load, route) {
  const scope = session?.token && key ? `${session.id}:${key}` : null;
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const active = useRef(null);
  const reload = useCallback(() => {
    active.current?.abort();
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    load(session, key, signal).then((data) => {
      if (!signal.aborted) setResult({ scope, data });
    }).catch((error) => {
      if (!signal.aborted) setResult((previous) => ({ scope, error, data: previous?.scope === scope ? previous.data : undefined }));
    });

    const refresh = () => { if (!document.hidden) reload(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 30_000);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(interval);
    };
  }, [scope, key, load, session, revision, route, reload]);

  const current = scope && result?.scope === scope ? result : null;
  const update = (transform) => {
    setResult((previous) => previous?.scope === scope && previous.data
      ? { ...previous, data: transform(previous.data) }
      : previous);
  };
  return { data: current?.data, error: current?.error, loading: Boolean(scope && !current), reload, update };
}
