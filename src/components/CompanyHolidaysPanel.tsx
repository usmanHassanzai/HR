import { useState } from 'react';
import { Loader2, PartyPopper, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Profile } from '../utils/kpiHelpers';
import { CompanyHoliday, holidayDateKey, localDateYmd } from '../utils/companyHolidays';

interface CompanyHolidaysPanelProps {
  profile: Profile;
  holidays: CompanyHoliday[];
  onChanged: () => void;
}

export default function CompanyHolidaysPanel({ profile, holidays, onChanged }: CompanyHolidaysPanelProps) {
  const [date, setDate] = useState(localDateYmd());
  const [name, setName] = useState('');
  const [officeClosed, setOfficeClosed] = useState(true);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const save = async () => {
    const label = name.trim();
    if (!profile.company_id) {
      setMsg('This account is not linked to a company.');
      return;
    }
    if (!date || !label) {
      setMsg('Choose a date and a holiday name.');
      return;
    }
    setSaving(true);
    setMsg('');
    const { error } = await supabase.from('company_holidays').upsert(
      {
        company_id: profile.company_id,
        holiday_date: date,
        name: label,
        office_closed: officeClosed,
        note: note.trim() || null,
        created_by: profile.id,
      },
      { onConflict: 'company_id,holiday_date' },
    );
    setSaving(false);
    if (error) {
      setMsg(error.message.includes('company_holidays')
        ? 'Holiday scheduling is not on the live database yet. Run the holiday migration in Supabase, then try again.'
        : error.message);
      return;
    }
    setName('');
    setNote('');
    setMsg(officeClosed
      ? `${label} is scheduled. The office is closed that day, so nobody is marked absent.`
      : `${label} is scheduled. The office stays open, so a missed shift can still be marked absent.`);
    onChanged();
  };

  const remove = async (id: string) => {
    setRemovingId(id);
    setMsg('');
    const { error } = await supabase.from('company_holidays').delete().eq('id', id);
    setRemovingId(null);
    if (error) {
      setMsg(error.message);
      return;
    }
    setMsg('Holiday removed.');
    onChanged();
  };

  const sorted = [...holidays].sort((a, b) =>
    holidayDateKey(b.holiday_date).localeCompare(holidayDateKey(a.holiday_date)),
  );

  return (
    <section className="admin-attendance-card glass-panel">
      <h3>
        <PartyPopper size={18} /> Office holidays
      </h3>
      <p>
        Schedule a day the office is closed. Employees, managers, and HR stay off the absent list that day and the
        attendance history shows a holiday instead. On a normal working day, anyone who never checks in is marked
        absent after their shift ends.
      </p>

      {msg && (
        <div
          className={`admin-attendance-alert ${/not on the live|error|failed/i.test(msg) ? 'admin-attendance-alert--error' : 'admin-attendance-alert--success'}`}
          role="status"
        >
          <span>{msg}</span>
        </div>
      )}

      <div className="attendance-form-grid">
        <div className="form-group">
          <label htmlFor="holiday-date">Date</label>
          <input id="holiday-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="form-group">
          <label htmlFor="holiday-name">Holiday name</label>
          <input
            id="holiday-name"
            type="text"
            value={name}
            maxLength={80}
            placeholder="Eid, Christmas, company day"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="form-group">
          <label htmlFor="holiday-note">Note</label>
          <input
            id="holiday-note"
            type="text"
            value={note}
            maxLength={160}
            placeholder="Optional"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>

      <label className="holiday-closed-check">
        <input
          type="checkbox"
          checked={officeClosed}
          onChange={(e) => setOfficeClosed(e.target.checked)}
        />
        Office is closed — do not mark anyone absent
      </label>

      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
        {saving ? <Loader2 size={16} className="spin-icon" /> : <PartyPopper size={16} />}
        Save holiday
      </button>

      {sorted.length === 0 ? (
        <p className="attendance-empty" style={{ marginTop: '1rem' }}>
          No holidays scheduled yet.
        </p>
      ) : (
        <div className="holiday-list">
          {sorted.map((holiday) => (
            <article key={holiday.id} className="holiday-list__item">
              <div>
                <strong>{holiday.name}</strong>
                <span>
                  {holidayDateKey(holiday.holiday_date)}
                  {' · '}
                  {holiday.office_closed ? 'Office closed' : 'Office open'}
                  {holiday.note ? ` · ${holiday.note}` : ''}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={removingId === holiday.id}
                onClick={() => void remove(holiday.id)}
              >
                {removingId === holiday.id ? <Loader2 size={14} className="spin-icon" /> : <Trash2 size={14} />}
                Remove
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
