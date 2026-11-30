import { useRef, useState } from 'react';

export default function useWorkspaceAction() {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action, onSuccess, onFailure) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await action();
      onSuccess?.(result);
    } catch (reason) {
      setError(reason.message);
      onFailure?.(reason);
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  return { busy, error, clear: () => setError(''), run };
}
