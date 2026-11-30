import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  ChevronRight,
  Download,
  History,
  Loader2,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Profile } from '../utils/kpiHelpers';
import { Department } from '../utils/departmentHelpers';
import { TeamAttendanceHistoryRow, formatWorkDuration } from '../utils/shiftHelpers';
import { downloadAttendanceCsv, downloadTeamAttendanceCsv } from '../utils/exportAttendance';
import { AttendanceBrowseView, attendanceYearOptions, historyMonthParam } from '../utils/attendancePeriod';
import { attendanceBrowseRange, decoratePersonHolidayRows, type CompanyHoliday } from '../utils/companyHolidays';
import { reconcileEndedShiftAttendance } from '../utils/reconcileAttendance';
import AttendanceMonthWiseList from './AttendanceMonthWiseList';
import AttendanceHistoryRecords from './AttendanceHistoryRecords';
import '../styles/admin-attendance.css';

interface AdminAttendanceDirectoryProps {
  departments: Department[];
  initialUserId?: string;
  holidays?: CompanyHoliday[];
}

interface EmployeeGroup {
  user: Profile;
  rows: TeamAttendanceHistoryRow[];
}

type ViewStep = 'departments' | 'employees' | 'history';

const UNASSIGNED_KEY = '__unassigned__';
const HR_GROUP_KEY = '__hr__';

function groupKeyForUser(user: Profile): string {
  if (user.role === 'hr' && !user.department_id) return HR_GROUP_KEY;
  return user.department_id || UNASSIGNED_KEY;
}

function groupLabelForKey(key: string, deptName?: string | null): string {
  if (key === HR_GROUP_KEY) return 'Human Resources';
  if (key === UNASSIGNED_KEY) return 'No department';
  return deptName || 'Department';
}

function peopleCountLabel(count: number, groupKey: string): string {
  if (groupKey === HR_GROUP_KEY) {
    return `${count} HR member${count !== 1 ? 's' : ''}`;
  }
  return `${count} team member${count !== 1 ? 's' : ''}`;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

function roleLabel(role: string): string {
  if (role === 'manager') return 'Manager';
  if (role === 'admin') return 'Admin';
  if (role === 'hr') return 'HR';
  return 'Employee';
}

function mapRowToRecord(r: TeamAttendanceHistoryRow) {
  return {
    id: r.id,
    user_id: r.user_id,
    attendance_date: r.attendance_date,
    status: r.status as 'present',
    approval_status: r.approval_status as 'approved',
    clock_in_at: r.clock_in_at,
    clock_out_at: r.clock_out_at,
    attendance_source: r.attendance_source || 'manual',
    notes: r.notes,
    marked_by: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: r.attendance_date,
  };
}

function resolveInitialNav(
  initialUserId: string | undefined,
  employees: Profile[],
): { step: ViewStep; deptId: string | null; userId: string | null } {
  if (!initialUserId) {
    return { step: 'departments', deptId: null, userId: null };
  }
  const user = employees.find((e) => e.id === initialUserId);
  if (!user) {
    return { step: 'departments', deptId: null, userId: null };
  }
  return {
    step: 'history',
    deptId: groupKeyForUser(user),
    userId: user.id,
  };
}

export default function AdminAttendanceDirectory({
  departments,
  initialUserId,
  holidays = [],
}: AdminAttendanceDirectoryProps) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [browsePeriod, setBrowsePeriod] = useState<AttendanceBrowseView>('month');
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [rows, setRows] = useState<TeamAttendanceHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [viewStep, setViewStep] = useState<ViewStep>('departments');
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  /** Only apply deep-link once per initialUserId — do not reset browse on refresh. */
  const appliedInitialUserId = useRef<string | null>(null);

  const yearOptions = attendanceYearOptions(null, now, 8);
  const monthLabel = new Date(year, month - 1, 1).toLocaleString('default', { month: 'long', year: 'numeric' });
  const yearLabel = String(year);
  const periodLabel = browsePeriod === 'month' ? monthLabel : yearLabel;

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      await reconcileEndedShiftAttendance();
    }
    const { data: users, error: usersErr } = await supabase.rpc('get_all_users_admin');
    if (usersErr) {
      if (!silent) {
        setEmployees([]);
        setRows([]);
        setLoading(false);
      }
      return;
    }

    const orgEmployees = ((users || []) as Profile[]).filter((u) => !u.is_demo && u.role !== 'admin');
    setEmployees(orgEmployees);

    const { data, error } = await supabase.rpc('get_team_attendance_history', {
      p_year: year,
      p_month: historyMonthParam(browsePeriod, month),
      p_user_id: null,
      p_department_id: null,
      p_scope: 'company',
    });

    const allRows = !error ? ((data || []) as TeamAttendanceHistoryRow[]) : [];
    const allowedIds = new Set(orgEmployees.map((u) => u.id));
    setRows(allRows.filter((r) => allowedIds.has(r.user_id)));
    if (!silent) setLoading(false);
  }, [year, month, browsePeriod]);

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => {
      void load(true);
    }, 20000);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!initialUserId || employees.length === 0) return;
    if (appliedInitialUserId.current === initialUserId) return;
    const nav = resolveInitialNav(initialUserId, employees);
    if (!nav.userId) return;
    setViewStep(nav.step);
    setSelectedDeptId(nav.deptId);
    setSelectedUserId(nav.userId);
    appliedInitialUserId.current = initialUserId;
  }, [initialUserId, employees]);

  const departmentSections = useMemo(() => {
    const deptMap = new Map<string, { dept: Department | null; employees: Profile[] }>();

    for (const emp of employees) {
      const key = groupKeyForUser(emp);
      if (!deptMap.has(key)) {
        const dept = departments.find((d) => d.id === emp.department_id) || null;
        deptMap.set(key, { dept, employees: [] });
      }
      deptMap.get(key)!.employees.push(emp);
    }

    const sections: { deptId: string; deptName: string; groups: EmployeeGroup[] }[] = [];

    for (const [key, { dept, employees: emps }] of deptMap) {
      const sorted = [...emps].sort((a, b) => a.full_name.localeCompare(b.full_name));
      const range = attendanceBrowseRange(year, month, browsePeriod);
      const groups: EmployeeGroup[] = sorted.map((user) => ({
        user,
        rows: decoratePersonHolidayRows(
          rows.filter((r) => r.user_id === user.id),
          user,
          holidays,
          range.start,
          range.end,
        ),
      }));

      sections.push({
        deptId: key,
        deptName: groupLabelForKey(key, dept?.name),
        groups,
      });
    }

    const sortRank = (id: string) => (id === HR_GROUP_KEY ? 2 : id === UNASSIGNED_KEY ? 3 : 0);
    return sections.sort((a, b) => {
      const ra = sortRank(a.deptId);
      const rb = sortRank(b.deptId);
      if (ra !== rb) return ra - rb;
      return a.deptName.localeCompare(b.deptName);
    });
  }, [employees, departments, rows, holidays, year, month, browsePeriod]);

  const selectedSection = useMemo(
    () => departmentSections.find((s) => s.deptId === selectedDeptId) || null,
    [departmentSections, selectedDeptId],
  );

  const selectedGroup = useMemo(() => {
    if (!selectedUserId || !selectedSection) return null;
    return selectedSection.groups.find((g) => g.user.id === selectedUserId) || null;
  }, [selectedSection, selectedUserId]);

  const totalEmployees = departmentSections.reduce((n, s) => n + s.groups.length, 0);
  const totalRecords = rows.length;
  const totalPresent = rows.filter((r) => r.clock_in_at).length;

  const exportEmployee = async (group: EmployeeGroup) => {
    setExporting(group.user.id);
    try {
      downloadAttendanceCsv(
        group.rows.map(mapRowToRecord),
        group.user.full_name,
        periodLabel,
      );
    } finally {
      setExporting(null);
    }
  };

  const exportDepartment = async (section: { deptName: string; groups: EmployeeGroup[] }) => {
    setExporting(section.deptName);
    try {
      const deptRows = section.groups.flatMap((g) => g.rows);
      downloadTeamAttendanceCsv(deptRows, `${section.deptName}-${periodLabel}`);
    } finally {
      setExporting(null);
    }
  };

  const exportAll = async () => {
    setExporting('__all__');
    try {
      downloadTeamAttendanceCsv(rows, periodLabel);
    } finally {
      setExporting(null);
    }
  };

  const openDepartment = (deptId: string) => {
    setSelectedDeptId(deptId);
    setSelectedUserId(null);
    setViewStep('employees');
  };

  const openEmployee = (userId: string) => {
    setSelectedUserId(userId);
    setViewStep('history');
  };

  const backToDepartments = () => {
    setViewStep('departments');
    setSelectedDeptId(null);
    setSelectedUserId(null);
  };

  const backToEmployees = () => {
    setViewStep('employees');
    setSelectedUserId(null);
  };

  const renderHistoryTable = (group: EmployeeGroup) => {
    if (browsePeriod === 'monthwise') {
      return <AttendanceMonthWiseList rows={group.rows} year={year} />;
    }
    if (group.rows.length === 0) {
      return (
        <p className="attendance-empty" style={{ padding: '1rem 0' }}>
          No attendance records for {periodLabel}.
        </p>
      );
    }
    return <AttendanceHistoryRecords rows={group.rows} variant="detailed" />;
  };

  const renderEmployeeRow = (group: EmployeeGroup, onSelect: () => void) => {
    const daysPresent = group.rows.filter((r) => r.clock_in_at).length;
    const totalMins = group.rows.reduce((s, r) => s + (r.work_minutes || 0), 0);

    return (
      <article key={group.user.id} className="admin-attendance-employee">
        <button
          type="button"
          className="admin-attendance-employee__toggle"
          onClick={onSelect}
        >
          <span className="admin-attendance-employee__avatar">{initials(group.user.full_name)}</span>
          <span className="admin-attendance-employee__info">
            <span className="admin-attendance-employee__name-row">
              <strong>{group.user.full_name}</strong>
              <span className={`admin-attendance-employee__role admin-attendance-employee__role--${group.user.role}`}>
                {roleLabel(group.user.role)}
              </span>
            </span>
            <span className="admin-attendance-employee__email">{group.user.email}</span>
            <span className="admin-attendance-employee__stats">
              <span className="admin-attendance-employee__stat">
                {daysPresent} day{daysPresent !== 1 ? 's' : ''}
              </span>
              <span className="admin-attendance-employee__stat">
                {formatWorkDuration(totalMins)} logged
              </span>
              <span className="admin-attendance-employee__stat">
                {group.rows.length} record{group.rows.length !== 1 ? 's' : ''}
              </span>
            </span>
          </span>
          <ChevronRight size={18} className="admin-attendance-employee__chev" />
        </button>
      </article>
    );
  };

  return (
    <section className="admin-attendance-card glass-panel">
      <h3>
        <History size={18} /> Attendance history
      </h3>
      <p>
        Choose a department or team group, then a person, to view attendance day by day, month by month, or for the full year.
        Download records for one person, a group, or everyone.
      </p>

      <div className="admin-attendance-info">
        <Calendar size={16} />
        <span>Company employees only — demo sandbox accounts are excluded.</span>
      </div>

      <div className="admin-attendance-filters">
        <div className="form-group">
          <label htmlFor="att-browse">Show</label>
          <select
            id="att-browse"
            value={browsePeriod}
            onChange={(e) => setBrowsePeriod(e.target.value as AttendanceBrowseView)}
          >
            <option value="month">This month (daily)</option>
            <option value="monthwise">Month by month</option>
            <option value="year">Full year</option>
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="att-year">Year</label>
          <select id="att-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        {browsePeriod === 'month' && (
          <div className="form-group">
            <label htmlFor="att-month">Month</label>
            <select id="att-month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {new Date(year, i, 1).toLocaleString('default', { month: 'long' })}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="admin-attendance-filters__actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={exporting !== null || rows.length === 0}
            onClick={() => void exportAll()}
          >
            {exporting === '__all__' ? <Loader2 size={14} className="spin-icon" /> : <Download size={14} />}
            Download all
          </button>
        </div>
      </div>

      {viewStep === 'departments' && (
        <div className="admin-attendance-stats" style={{ marginBottom: '1rem' }}>
          <div className="admin-attendance-stat">
            <Users size={16} />
            <span className="admin-attendance-stat__label">People</span>
            <strong>{totalEmployees}</strong>
          </div>
          <div className="admin-attendance-stat">
            <Calendar size={16} />
            <span className="admin-attendance-stat__label">Records ({periodLabel})</span>
            <strong>{totalRecords}</strong>
          </div>
          <div className="admin-attendance-stat">
            <History size={16} />
            <span className="admin-attendance-stat__label">Days with check-in</span>
            <strong>{totalPresent}</strong>
          </div>
        </div>
      )}

      {loading ? (
        <div className="admin-attendance-loading">
          <Loader2 size={28} className="spin-icon" />
          <span>Loading attendance history…</span>
        </div>
      ) : viewStep === 'departments' ? (
        departmentSections.length === 0 ? (
          <div className="admin-attendance-empty">
            <Users size={40} strokeWidth={1.25} />
            <h4>No employees found</h4>
            <p>Add employees under <strong>Users</strong> and assign them to departments.</p>
          </div>
        ) : (
          <div className="admin-attendance-dept-grid">
            {departmentSections.map((section) => {
              const deptRecords = section.groups.reduce((n, g) => n + g.rows.length, 0);
              const deptPresent = section.groups.reduce(
                (n, g) => n + g.rows.filter((r) => r.clock_in_at).length,
                0,
              );

              return (
                <button
                  key={section.deptId}
                  type="button"
                  className="admin-attendance-dept-card"
                  onClick={() => openDepartment(section.deptId)}
                >
                  <span className="admin-attendance-dept-card__icon">
                    <Building2 size={20} />
                  </span>
                  <span className="admin-attendance-dept-card__body">
                    <strong>{section.deptName}</strong>
                    <span className="admin-attendance-dept-card__meta">
                      {peopleCountLabel(section.groups.length, section.deptId)}
                      {' · '}
                      {deptRecords} record{deptRecords !== 1 ? 's' : ''}
                      {' · '}
                      {deptPresent} check-in{deptPresent !== 1 ? 's' : ''}
                    </span>
                  </span>
                  <ChevronRight size={18} className="admin-attendance-dept-card__chev" />
                </button>
              );
            })}
          </div>
        )
      ) : viewStep === 'employees' && selectedSection ? (
        <>
          <div className="admin-attendance-nav">
            <button type="button" className="admin-attendance-back" onClick={backToDepartments}>
              <ArrowLeft size={16} />
              Back to departments
            </button>
          </div>

          <div className="admin-attendance-dept-section">
            <div className="admin-attendance-dept-section__head">
              <h4>
                <Building2 size={16} />
                {selectedSection.deptName}
                <span className="admin-attendance-dept-section__meta">
                  {peopleCountLabel(selectedSection.groups.length, selectedSection.deptId)}
                </span>
              </h4>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={exporting !== null || selectedSection.groups.every((g) => g.rows.length === 0)}
                onClick={() => void exportDepartment(selectedSection)}
              >
                {exporting === selectedSection.deptName ? (
                  <Loader2 size={14} className="spin-icon" />
                ) : (
                  <Download size={14} />
                )}
                Download department
              </button>
            </div>

            <p className="admin-attendance-step-hint">
              Select a person to view their attendance history.
            </p>

            <div className="admin-attendance-employee-list">
              {selectedSection.groups.map((group) =>
                renderEmployeeRow(group, () => openEmployee(group.user.id)),
              )}
            </div>
          </div>
        </>
      ) : viewStep === 'history' && selectedGroup && selectedSection ? (
        <>
          <div className="admin-attendance-nav">
            <button type="button" className="admin-attendance-back" onClick={backToEmployees}>
              <ArrowLeft size={16} />
              Back to {selectedSection.deptName}
            </button>
          </div>

          <div className="admin-attendance-employee admin-attendance-employee--detail">
            <div className="admin-attendance-employee__header">
              <span className="admin-attendance-employee__avatar admin-attendance-employee__avatar--lg">
                {initials(selectedGroup.user.full_name)}
              </span>
              <div className="admin-attendance-employee__info">
                <span className="admin-attendance-employee__name-row">
                  <strong>{selectedGroup.user.full_name}</strong>
                  <span className={`admin-attendance-employee__role admin-attendance-employee__role--${selectedGroup.user.role}`}>
                    {roleLabel(selectedGroup.user.role)}
                  </span>
                </span>
                <span className="admin-attendance-employee__email">{selectedGroup.user.email}</span>
                <span className="admin-attendance-employee__dept">
                  <Building2 size={14} />
                  {selectedSection.deptName}
                </span>
              </div>
            </div>

            <div className="admin-attendance-employee__body admin-attendance-employee__body--detail">
              <div className="admin-attendance-employee__toolbar">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={exporting !== null || selectedGroup.rows.length === 0}
                  onClick={() => void exportEmployee(selectedGroup)}
                >
                  {exporting === selectedGroup.user.id ? (
                    <Loader2 size={14} className="spin-icon" />
                  ) : (
                    <Download size={14} />
                  )}
                  Download CSV
                </button>
              </div>
              {renderHistoryTable(selectedGroup)}
            </div>
          </div>
        </>
      ) : (
        <div className="admin-attendance-empty">
          <Users size={40} strokeWidth={1.25} />
          <h4>Nothing to show</h4>
          <p>
            <button type="button" className="admin-attendance-back admin-attendance-back--inline" onClick={backToDepartments}>
              <ArrowLeft size={14} />
              Back to departments
            </button>
          </p>
        </div>
      )}
    </section>
  );
}
