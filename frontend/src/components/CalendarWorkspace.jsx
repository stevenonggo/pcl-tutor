import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ConfirmDialog from './ConfirmDialog';
import WorkspaceStatus from './WorkspaceStatus';
import { Icon } from './icons';
import { slotKey } from '../lib/slots';
import { addDaysISO, datesForWeek, formatShort, parseISODate, todayISO, weekdayShort } from '../lib/dates';
import useWorkspaceAction from '../lib/useWorkspaceAction';

function pretty(date) {
  return formatShort(date);
}

export default function CalendarWorkspace({ items = [], availability = {}, availabilityQuery, tutorId, selectedDate, onDateChange, allowManage = false, onRemoveAvailability, onAddAvailability, onAddSlot }) {
  const navigate = useNavigate();
  const dates = datesForWeek(0, selectedDate);
  const [selectedMode, setSelectedMode] = useState('All');
  // Announced to screen readers as well as being visible, so a removal is never silent.
  const [notice, setNotice] = useState('');
  // Removal is destructive, so it waits for a confirmation and stays undoable.
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const [lastRemoved, setLastRemoved] = useState(null);
  const action = useWorkspaceAction();
  const slotsUnavailable = availabilityQuery && !availabilityQuery.data && (availabilityQuery.loading || availabilityQuery.error);
  const slots = (availability?.[tutorId]?.[selectedDate] || []).filter((slot) => !slot.reserved);
  const dayItems = items.filter((item) => item.date === selectedDate && (selectedMode === 'All' || item.type === selectedMode.toLowerCase()));

  const selectDay = (date) => {
    onDateChange(date);
    setNotice('');
    setLastRemoved(null);
    action.clear();
  };
  const shiftWeek = (amount) => selectDay(addDaysISO(dates[0], amount * 7));

  const confirmRemove = () => {
    if (!pendingRemoval) return;
    const { slot, date } = pendingRemoval;
    action.run(() => onRemoveAvailability(tutorId, date, slot), () => {
      setPendingRemoval(null);
      setLastRemoved({ slot, date });
      setNotice(`Removed the ${slot.time} ${slot.mode.toLowerCase()} slot on ${pretty(date)}.`);
    }, () => setPendingRemoval(null));
  };

  const undoRemove = () => {
    if (!lastRemoved) return;
    const { slot, date } = lastRemoved;
    action.run(() => onAddAvailability(tutorId, date, slot), () => {
      setNotice(`Restored the ${slot.time} ${slot.mode.toLowerCase()} slot on ${pretty(date)}.`);
      setLastRemoved(null);
    });
  };

  // On the Availability page the caller passes onAddSlot to scroll to and focus the
  // publishing form. Elsewhere it falls back to navigating there.
  const manageClick = () => {
    setNotice('');
    if (onAddSlot) onAddSlot();
    else navigate('/availability');
  };

  return (
    <section className="calendar-workspace">
      <div className="calendar-workspace-head">
        <div><span className="eyebrow">Interactive calendar</span><h2>{pretty(dates[0])} — {pretty(dates[6])}</h2><p>Pick a day to see the exact sessions, requests, or open tutoring times.</p></div>
        <div className="calendar-controls"><button className="icon-button" onClick={() => shiftWeek(-1)} aria-label="Previous week"><Icon name="arrowLeft" size={16} /></button><button className="ghost-button" onClick={() => selectDay(todayISO())}>This week</button><button className="icon-button" onClick={() => shiftWeek(1)} aria-label="Next week"><Icon name="arrowRight" size={16} /></button></div>
      </div>

      <div className="week-strip">
        {dates.map((date) => {
          const count = items.filter((item) => item.date === date).length;
          const openCount = tutorId ? (availability?.[tutorId]?.[date] || []).filter((slot) => !slot.reserved).length : 0;
          return (
            <button type="button" key={date} className={`week-day ${selectedDate === date ? 'selected' : ''}`} onClick={() => selectDay(date)}>
              <span>{weekdayShort(date)}</span>
              <strong>{parseISODate(date).getDate()}</strong>
              <small>{tutorId ? (slotsUnavailable ? '—' : `${openCount} open`) : `${count} item${count !== 1 ? 's' : ''}`}</small>
            </button>
          );
        })}
      </div>

      <div className="calendar-workspace-body">
        <div className="agenda-panel">
          <div className="agenda-head"><div><span className="eyebrow">Selected day</span><h3>{pretty(selectedDate)}</h3></div><div className="segmented-tabs">{['All', 'Session', 'Request'].map((item) => <button key={item} type="button" className={selectedMode === item ? 'selected' : ''} onClick={() => setSelectedMode(item)}>{item}</button>)}</div></div>
          {dayItems.length ? <div className="agenda-list">{dayItems.sort((a, b) => a.time.localeCompare(b.time)).map((item) => <article className="agenda-item" key={item.id}><div className="agenda-time"><strong>{item.time}</strong><span>{item.mode || 'Study session'}</span></div><div className="agenda-line"><span className={`event-dot ${item.type}`} /></div><div className="agenda-copy"><strong>{item.label}</strong><p>{item.detail || 'Open the session to see more details.'}</p></div>{item.type !== 'event' && <button className="icon-button" onClick={() => navigate(item.type === 'request' ? '/requests' : `/sessions?date=${item.date}`)} aria-label={item.type === 'request' ? 'Open request' : 'Open session'}><Icon name="arrowRight" size={15} /></button>}</article>)}</div> : !(allowManage && slotsUnavailable) && <div className="empty-state calendar-empty"><Icon name="calendar" size={22} /><strong>No scheduled items for this day.</strong><span>Choose another day or use the open time to plan your next session.</span></div>}
        </div>

        {tutorId && (
          <aside className="open-slots-panel">
            <div className="agenda-head"><div><span className="eyebrow">Open availability</span>{!slotsUnavailable && <h3>{slots.length ? `${slots.length} slot${slots.length > 1 ? 's' : ''}` : 'No open slots'}</h3>}</div></div>
            {availabilityQuery && <WorkspaceStatus query={availabilityQuery} label="availability" />}
            {slots.length ? <div className="open-slot-list">{slots.map((slot) => <div className="open-slot" key={slotKey(slot)}><div className="open-slot-main"><span className="open-slot-time">{slot.time}</span><span className={`mode-pill tiny ${slot.mode.toLowerCase()}`}>{slot.mode}</span></div>{slot.mode === 'Offline' && <span className="open-slot-place">{slot.location}</span>}{allowManage && <button className="icon-button" disabled={action.busy} onClick={() => { action.clear(); setPendingRemoval({ slot, date: selectedDate }); }} aria-label={`Remove ${slot.time} ${slot.mode} slot`}><Icon name="close" size={14} /></button>}</div>)}</div> : !slotsUnavailable && <p className="panel-note">You have no open slot on this day yet. Publish one to make it discoverable.</p>}
            {action.error && <p className="form-error" role="alert">{action.error}</p>}
            {notice && <p className="open-slot-notice" role="status"><span>{notice}</span>{lastRemoved && <button type="button" className="notice-undo" disabled={action.busy} onClick={undoRemove}>Undo</button>}</p>}
            {allowManage && <button className="primary-button full" onClick={manageClick}>{onAddSlot ? 'Add another slot' : 'Manage availability'} <Icon name="arrowRight" size={15} /></button>}
          </aside>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingRemoval)}
        title="Remove this open slot?"
        description={pendingRemoval
          ? `The ${pendingRemoval.slot.time} ${pendingRemoval.slot.mode.toLowerCase()} slot on ${pretty(pendingRemoval.date)} will stop being offered to students. You can undo this straight afterwards.`
          : ''}
        confirmLabel="Remove slot"
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemoval(null)}
        busy={action.busy}
      />
    </section>
  );
}
