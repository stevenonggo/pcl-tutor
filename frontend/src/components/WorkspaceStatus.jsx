import React from 'react';

export default function WorkspaceStatus({ query, label }) {
  if (query.loading) return <div className="empty-state" role="status">Loading {label}…</div>;
  if (!query.error) return null;
  return (
    <div className="empty-state" role="alert">
      <strong>Could not load {label}.</strong>
      <span>{query.error.message}</span>
      <button type="button" className="ghost-button" onClick={query.reload}>Try again</button>
    </div>
  );
}
