import React, { useState } from 'react';
import { SUBJECTS } from '../data/catalog';
import { Icon } from '../components/icons';

export default function SubjectsPage({ user, onUpdateTutor }) {
  const [subjects, setSubjects] = useState(user?.subjects || []);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!user || user.role !== 'tutor') return <div className="empty-state large"><strong>Subject management is tutor-only.</strong><span>Students discover subjects through the Find a Tutor page.</span></div>;
  const toggle = (subject) => { setSaved(false); setSubjects((current) => current.includes(subject) ? current.filter((item) => item !== subject) : [...current, subject]); };
  const save = async () => {
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      await onUpdateTutor({ subjects });
      setSaved(true);
    } catch (reason) {
      setError(reason.kind === 'expired' ? reason.message : 'Could not save your subjects. Try again.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="workspace-page">
      <header className="workspace-header"><div><span className="eyebrow">Tutor profile</span><h1>Subjects you teach.</h1><p>Keep this list short and accurate so students can find you for the right course.</p></div><button className="primary-button" onClick={save} disabled={saving}><Icon name="check" size={16} /> Save subjects</button></header>
      {error && <div className="form-error" role="alert">{error}</div>}
      <section className="subjects-manager-card"><div className="section-head-inline"><div><span className="eyebrow">Current teaching list</span><h2>{subjects.length} subject{subjects.length !== 1 ? 's' : ''}</h2><p>Tap a subject to include or remove it from your tutor profile.</p></div>{saved && <span className="save-confirm"><Icon name="check" size={14} /> Subjects saved</span>}</div><div className="subjects-manager-grid">{SUBJECTS.map((subject) => <button type="button" key={subject} className={`subject-manager-item ${subjects.includes(subject) ? 'selected' : ''}`} onClick={() => toggle(subject)}><span>{subjects.includes(subject) ? <Icon name="check" size={15} /> : <span className="subject-empty-mark" />}</span><strong>{subject}</strong></button>)}</div></section>
    </div>
  );
}
