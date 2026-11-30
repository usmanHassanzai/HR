import type { TeamAttendanceHistoryRow } from './shiftHelpers';
import type { AttendanceBrowseView } from './attendancePeriod';

export interface CompanyHoliday {
  id: string;
  holiday_date: string;
  name: string;
  office_closed: boolean;
  note: string | null;
}

export function localDateYmd(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function holidayDateKey(value: string): string {
  return String(value).slice(0, 10);
}

export function holidayEnjoyMessage(name: string): string {
  const label = name.trim() || 'Holiday';
  return `Office closed for ${label}. Enjoy the holiday.`;
}

export function attendanceBrowseRange(
  year: number,
  month: number,
  view: AttendanceBrowseView,
): { start: string; end: string } {
  if (view === 'month') {
    const last = new Date(year, month, 0).getDate();
    const mm = String(month).padStart(2, '0');
    return {
      start: `${year}-${mm}-01`,
      end: `${year}-${mm}-${String(last).padStart(2, '0')}`,
    };
  }
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

function closedOn(holidays: CompanyHoliday[], dateKey: string): CompanyHoliday | null {
  return (
    holidays.find((h) => h.office_closed && holidayDateKey(h.holiday_date) === dateKey) || null
  );
}

/** Closed holidays replace a no-show with a holiday, and fill days that have no attendance row yet. */
export function decoratePersonHolidayRows(
  rows: TeamAttendanceHistoryRow[],
  person: { id: string; full_name: string; role: string; created_at?: string | null },
  holidays: CompanyHoliday[],
  rangeStart: string,
  rangeEnd: string,
  today = localDateYmd(),
): TeamAttendanceHistoryRow[] {
  const joined = person.created_at ? holidayDateKey(person.created_at) : '';
  const decorated = rows.map((row) => {
    const holiday = closedOn(holidays, holidayDateKey(row.attendance_date));
    if (!holiday || row.clock_in_at) return row;
    if (row.status === 'on_leave' || (row.notes || '').startsWith('Approved leave')) return row;
    return {
      ...row,
      status: 'holiday',
      shift_name: holiday.name,
      notes: holidayEnjoyMessage(holiday.name),
      work_minutes: null,
    };
  });

  const seen = new Set(decorated.map((row) => holidayDateKey(row.attendance_date)));
  const extras: TeamAttendanceHistoryRow[] = [];
  for (const holiday of holidays) {
    if (!holiday.office_closed) continue;
    const date = holidayDateKey(holiday.holiday_date);
    if (date < rangeStart || date > rangeEnd || date > today) continue;
    if (joined && date < joined) continue;
    if (seen.has(date)) continue;
    extras.push({
      id: `holiday:${person.id}:${date}`,
      user_id: person.id,
      employee_name: person.full_name,
      employee_role: person.role,
      department_name: null,
      attendance_date: date,
      status: 'holiday',
      approval_status: 'approved',
      clock_in_at: null,
      clock_out_at: null,
      attendance_source: null,
      work_minutes: null,
      shift_name: holiday.name,
      notes: holidayEnjoyMessage(holiday.name),
    });
  }

  return [...decorated, ...extras].sort((a, b) =>
    holidayDateKey(b.attendance_date).localeCompare(holidayDateKey(a.attendance_date)),
  );
}
