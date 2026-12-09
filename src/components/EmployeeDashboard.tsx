import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { supabase } from '../lib/supabase';
import { isKpiPaused, isKpiViewedByAssignee, kpiProgressBadge, Profile, Kpi } from '../utils/kpiHelpers';
import { hydrateKpiLastEdits } from '../utils/kpiAssignmentEdits';
import { markAssignedKpisViewed } from '../utils/kpiViewed';
import { RefreshCw, BarChart2, Trophy, KeyRound, CalendarCheck, Settings, Target, Search, FileText, PauseCircle, Scale } from 'lucide-react';
import ExportButton from './ExportButton';
import ChangePasswordModal from './ChangePasswordModal';
import PrivacyPolicyLink from './PrivacyPolicyLink';
import { emailKpiOverdue } from '../utils/kpiEmail';
import { runOverdueKpiCheckOnce } from '../utils/overdueKpiCheck';
import KpiAssignmentDetails from './KpiAssignmentDetails';
import TabFallback from './TabFallback';
import KeepPane from './KeepPane';
import AdminSidebarNav, { findAdminNavIcon, type AdminNavGroup } from './AdminSidebarNav';
import AdminHamburgerButton from './AdminHamburgerButton';
import '../styles/admin-dashboard.css';
import '../styles/manager-personal.css';
import { formatKpiWeight, KPI_WEIGHT_CAP } from '../utils/kpiWeightHelpers';
import {
  availableKpiYears,
  groupCompletedKpisByMonth,
  historyKpisForPeriod,
  isKpiLatePenaltyApplied,
  kpiCompletionTimestamp,
  kpisForPeriod,
  periodLabel,
  type KpiPeriodMode,
} from '../utils/kpiScoreHelpers';
import { displayedAwardedWeightage, ownTaskWeightageHidden } from '../utils/weightageReveal';
import { karachiYearMonth, kpiCategoryMeta } from '../utils/kpiCategories';
import { formatLatePenaltyLabel, kpiScoringRule } from '../utils/kpiScoringRules';
import { fetchRewardsSummary, type RewardsSummary } from '../utils/rewardsHelpers';
import KpiEvaluationBlock from './KpiEvaluationBlock';
import KpiScoreboardSummary from './KpiScoreboardSummary';
import AssignedTaskHistory from './AssignedTaskHistory';
import CurrentMonthCompletedTasks from './CurrentMonthCompletedTasks';
import '../styles/employee-mobile.css';
import '../styles/employee-kpis.css';
import { readSessionString, writeSessionString } from '../utils/persistedUiState';
import { useHistorySyncedTab } from '../utils/useHistoryNavigation';
import { parseAppHash, writeAppHash } from '../utils/appHashRoute';
import { isNativeApp } from '../utils/nativePlatform';
import { scrollNavTarget } from '../utils/notificationDeepLink';

const EmployeeRewardsPanel = lazy(() => import('./EmployeeRewardsPanel'));
const AttendanceLeavePanel = lazy(() => import('./AttendanceLeavePanel'));
const DailyWorkReportPanel = lazy(() => import('./DailyWorkReportPanel'));
const AccountSecurityPanel = lazy(() => import('./AccountSecurityPanel'));
const AutoAttendanceSavePanel = lazy(() => import('./AutoAttendanceSavePanel'));
const AttendanceNotificationSetting = lazy(() => import('./AttendanceNotificationSetting'));
const BackupCodesLowBanner = lazy(() => import('./BackupCodesLowBanner'));
const ScoreWeightagePanel = lazy(() => import('./ScoreWeightagePanel'));

type EmployeeTab = 'kpis' | 'attendance' | 'rewards' | 'dailyReport' | 'settings' | 'scoreWeightage';
const EMPLOYEE_TAB_KEY = 'scorr-employee-active-tab';
const EMPLOYEE_TABS: EmployeeTab[] = ['kpis', 'attendance', 'rewards', 'dailyReport', 'scoreWeightage', 'settings'];
/** Rewards catalog/tab hidden for employees on web + native (all breakpoints). */
const EMPLOYEE_REWARDS_HIDDEN = true;

function initialEmployeeTab(): EmployeeTab {
  const fromHash = parseAppHash()?.tab;
  const raw = (fromHash && EMPLOYEE_TABS.includes(fromHash as EmployeeTab) ? fromHash : null)
    ?? readSessionString(EMPLOYEE_TAB_KEY);
  if (raw === 'rewards' && EMPLOYEE_REWARDS_HIDDEN) return 'kpis';
  if (raw && EMPLOYEE_TABS.includes(raw as EmployeeTab)) return raw as EmployeeTab;
  return 'kpis';
}

interface EmployeeDashboardProps {
  profile: Profile;
  readOnlyUser?: Profile | null; // For manager view-only mode
  onBackToLeaderboard?: () => void;
  hideChangePassword?: boolean; // Manager dashboard already shows it in the parent tab bar
}

export default function EmployeeDashboard({ profile, readOnlyUser, onBackToLeaderboard, hideChangePassword }: EmployeeDashboardProps) {
  const activeUser = readOnlyUser || profile;
  const isReadOnly = !!readOnlyUser;

  const [kpis, setKpis] = useState<Kpi[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<EmployeeTab>(() => (isReadOnly ? 'kpis' : initialEmployeeTab()));
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const initialYm = useMemo(() => karachiYearMonth(), []);
  const [periodMode, setPeriodMode] = useState<KpiPeriodMode>('month');
  const [filterYear, setFilterYear] = useState(initialYm.year);
  const [filterMonth, setFilterMonth] = useState(initialYm.monthIndex);
  const [kpiSearch, setKpiSearch] = useState('');
  const [listMode, setListMode] = useState<'open' | 'history'>('open');
  const [focusKpiId, setFocusKpiId] = useState<string | null>(null);
  const [rewardsFocusId, setRewardsFocusId] = useState<string | null>(null);
  const [rewardsSummary, setRewardsSummary] = useState<RewardsSummary | null>(null);
  const [redemptions, setRedemptions] = useState<{
    id: string;
    points_used: number;
    status: string;
    redeemed_at: string;
    rewards_catalog?: { name: string } | null;
  }[]>([]);

  useEffect(() => {
    if (isReadOnly) return;
    writeSessionString(EMPLOYEE_TAB_KEY, activeTab);
    if (activeTab !== 'attendance') writeAppHash(activeTab);
    else {
      const sub = parseAppHash()?.sub;
      writeAppHash('attendance', sub);
    }
  }, [activeTab, isReadOnly]);

  useEffect(() => {
    if (EMPLOYEE_REWARDS_HIDDEN && activeTab === 'rewards') setActiveTab('kpis');
  }, [activeTab]);

  useHistorySyncedTab(activeTab, setActiveTab, {
    key: 'scorr-employee-tab',
    enabled: !isReadOnly,
    trapAtRoot: !isNativeApp(),
  });

  useEffect(() => {
    if (isReadOnly) return;
    const openTab = (e: Event) => {
      const detail = (e as CustomEvent<{
        tab?: string;
        kpiId?: string;
        awardId?: string;
        redemptionId?: string;
      }>).detail;
      const next = detail?.tab;
      if (!next || !EMPLOYEE_TABS.includes(next as EmployeeTab)) return;
      if (detail.kpiId) setFocusKpiId(detail.kpiId);
      if (detail.awardId || detail.redemptionId) {
        setRewardsFocusId(detail.awardId || detail.redemptionId || null);
      }
      // Rewards tab is disabled for employees — never navigate there.
      setActiveTab(
        next === 'rewards' && EMPLOYEE_REWARDS_HIDDEN
          ? 'kpis'
          : (next as EmployeeTab),
      );
      setNavOpen(false);
    };
    window.addEventListener('scorr-open-employee-tab', openTab);
    return () => window.removeEventListener('scorr-open-employee-tab', openTab);
  }, [isReadOnly]);

  useEffect(() => {
    if (!focusKpiId || !kpis.length || activeTab !== 'kpis') return;
    const hit = kpis.find((k) => k.id === focusKpiId);
    if (!hit) return;
    setListMode(hit.completion_status === 'completed' ? 'history' : 'open');
    setPeriodMode('overall');
    scrollNavTarget(focusKpiId);
  }, [focusKpiId, kpis, activeTab]);

  useEffect(() => {
    if (!rewardsFocusId || activeTab !== 'rewards') return;
    scrollNavTarget(rewardsFocusId);
  }, [rewardsFocusId, activeTab, redemptions]);

  const fetchRewardsMeta = async () => {
    try {
      const [summary, redemRes] = await Promise.all([
        fetchRewardsSummary(activeUser.id),
        supabase
          .from('reward_redemptions')
          .select('id, points_used, status, redeemed_at, rewards_catalog(name)')
          .eq('employee_id', activeUser.id)
          .order('redeemed_at', { ascending: false })
          .limit(24),
      ]);
      setRewardsSummary(summary);
      type RedemptionRow = (typeof redemptions)[number];
      const mapped: RedemptionRow[] = (redemRes.data || []).map((row) => {
        const catalog = row.rewards_catalog as { name?: string } | { name?: string }[] | null | undefined;
        const name = Array.isArray(catalog) ? catalog[0]?.name : catalog?.name;
        return {
          id: String(row.id),
          points_used: Number(row.points_used) || 0,
          status: String(row.status || ''),
          redeemed_at: String(row.redeemed_at || ''),
          rewards_catalog: name ? { name } : null,
        };
      });
      setRedemptions(mapped);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchKpis = async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const { data, error } = await supabase
        .from('kpis')
        .select('*')
        .eq('user_id', activeUser.id)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching KPIs:', error);
      } else {
        setKpis(await hydrateKpiLastEdits((data as Kpi[]) || []));
      }
      await fetchRewardsMeta();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchKpis();
    if (!isReadOnly) {
      runOverdueKpiCheckOnce((rows) => {
        rows.forEach((row) => {
          if (row.emp_email) {
            emailKpiOverdue(
              row.emp_email,
              row.emp_name || '',
              row.department || '',
              row.end_date || '',
              row.redo_count || 0,
            );
          }
        });
      });
    }

    // Subscribe to KPI changes for this user
    const subscription = supabase
      .channel(`public:kpis:user=${activeUser.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'kpis',
          filter: `user_id=eq.${activeUser.id}`,
        },
        () => {
          fetchKpis({ silent: true });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(subscription);
    };
  }, [activeUser.id]);

  useEffect(() => {
    if (isReadOnly || activeTab !== 'kpis') return;
    const ids = kpis.filter((k) => !isKpiViewedByAssignee(k)).map((k) => k.id);
    if (!ids.length) return;

    let cancelled = false;
    let retryTimer: number | undefined;

    const mark = () => {
      void markAssignedKpisViewed(ids).then((result) => {
        if (!result.ok) {
          // Do not optimistic-update — that blocked retries and left admin on “Not viewed yet”.
          if (!cancelled) retryTimer = window.setTimeout(mark, 2500);
          return;
        }
        // count === 0: already viewed on server. Still apply local patch when rows were updated
        // even if this effect was superseded — DB write succeeded.
        if (result.count <= 0) return;
        const now = new Date().toISOString();
        setKpis((prev) => prev.map((k) => (
          ids.includes(k.id)
            ? {
                ...k,
                viewed_at: k.viewed_at || now,
                viewed_by: k.viewed_by || activeUser.id,
                employee_progress: k.employee_progress === 'completed' || k.completion_status === 'completed'
                  ? k.employee_progress
                  : 'started',
              }
            : k
        )));
      });
    };

    // Mark immediately — a delayed kickoff was cleared whenever `kpis` re-rendered,
    // so assignee open never reached the DB and assigners stayed on “Not viewed yet”.
    mark();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [isReadOnly, activeTab, kpis, activeUser.id]);

  const patchKpiViewed = (kpiId: string) => {
    const now = new Date().toISOString();
    setKpis((prev) => prev.map((k) => (
      k.id === kpiId
        ? {
            ...k,
            viewed_at: k.viewed_at || now,
            viewed_by: k.viewed_by || activeUser.id,
            employee_progress: k.employee_progress === 'completed' || k.completion_status === 'completed'
              ? k.employee_progress
              : 'started',
          }
        : k
    )));
  };

  const years = useMemo(() => availableKpiYears(kpis), [kpis]);

  useEffect(() => {
    if (!years.length) return;
    if (!years.includes(filterYear)) setFilterYear(years[0]);
  }, [years, filterYear]);

  const periodKpis = useMemo(
    () => kpisForPeriod(kpis, periodMode, filterYear, filterMonth),
    [kpis, periodMode, filterYear, filterMonth],
  );
  const selectedLabel = periodLabel(periodMode, filterYear, filterMonth);

  const visibleKpis = useMemo(() => {
    const q = kpiSearch.trim().toLowerCase();
    if (!q) return periodKpis;
    return periodKpis.filter((k) => {
      const hay = `${k.name} ${k.description || ''} ${kpiCategoryMeta(k.kpi_category).label}`.toLowerCase();
      return hay.includes(q);
    });
  }, [periodKpis, kpiSearch]);

  const openKpis = useMemo(
    () =>
      [...visibleKpis.filter((k) => k.completion_status !== 'completed')].sort((a, b) =>
        (b.created_at || '').localeCompare(a.created_at || ''),
      ),
    [visibleKpis],
  );
  const activeOpenKpis = useMemo(
    () => openKpis.filter((k) => !isKpiPaused(k)),
    [openKpis],
  );
  const pausedOpenKpis = useMemo(
    () => openKpis.filter((k) => isKpiPaused(k)),
    [openKpis],
  );
  /** History: completed only in the selected calendar month/year (not date-span). */
  const historyKpis = useMemo(() => {
    const q = kpiSearch.trim().toLowerCase();
    let list = historyKpisForPeriod(kpis, periodMode, filterYear, filterMonth);
    if (q) {
      list = list.filter((k) => {
        const hay = `${k.name} ${k.description || ''} ${kpiCategoryMeta(k.kpi_category).label}`.toLowerCase();
        return hay.includes(q);
      });
    }
    return [...list].sort((a, b) => {
      const aKey = kpiCompletionTimestamp(a) || '';
      const bKey = kpiCompletionTimestamp(b) || '';
      return bKey.localeCompare(aKey);
    });
  }, [kpis, periodMode, filterYear, filterMonth, kpiSearch]);
  const historyGroups = useMemo(() => groupCompletedKpisByMonth(historyKpis), [historyKpis]);
  const listedKpis = listMode === 'history' ? historyKpis : activeOpenKpis;

  const patchKpi = (id: string, patch: Partial<Kpi>) => {
    setKpis((prev) => prev.map((k) => (k.id === id ? { ...k, ...patch } : k)));
  };

  const fmtDate = (d?: string | null) => {
    if (!d) return '—';
    return new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };

  const fmtFullDate = (iso?: string | null) => {
    if (!iso) return '—';
    const raw = iso.includes('T') ? iso : `${iso.slice(0, 10)}T00:00:00`;
    return new Date(raw).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const fmtMonthYear = (iso?: string | null) => {
    if (!iso) return '—';
    const raw = iso.includes('T') ? iso : `${iso.slice(0, 10)}T00:00:00`;
    return new Date(raw).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  };

  const dateRange = (start?: string | null, end?: string | null) => {
    const a = fmtDate(start);
    const b = fmtDate(end);
    if (a === '—' && b === '—') return '—';
    if (a === b) return a;
    return `${a} – ${b}`;
  };

  const navGroups = useMemo<AdminNavGroup[]>(() => [{
    label: 'Menu',
    items: [
      { id: 'kpis', label: 'My KPIs', icon: <BarChart2 size={16} /> },
      { id: 'attendance', label: 'Attendance', icon: <CalendarCheck size={16} /> },
      ...(!EMPLOYEE_REWARDS_HIDDEN
        ? [{ id: 'rewards', label: 'Rewards', icon: <Trophy size={16} /> }]
        : []),
      { id: 'dailyReport', label: 'Daily report', icon: <FileText size={16} /> },
      ...(!isReadOnly
        ? [{ id: 'scoreWeightage', label: 'Score weightage', icon: <Scale size={16} /> }]
        : []),
      { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
    ],
  }], [isReadOnly]);

  const pageIcon = findAdminNavIcon(navGroups, activeTab);
  const pageTitle = {
    kpis: 'My KPIs',
    attendance: 'Attendance',
    rewards: 'Rewards',
    dailyReport: 'Daily report',
    scoreWeightage: 'Score weightage',
    settings: 'Settings',
  }[activeTab];

  const kpiBoard = (
      <div className="emp-kpi-board">
      <KpiScoreboardSummary
        kpis={kpis}
        userId={activeUser.id}
        rewardsSummary={rewardsSummary}
        title="KPI scoreboard"
        deferAchievedUntilMonthEnd={!isReadOnly}
        period={{ mode: periodMode, month: filterMonth, year: filterYear }}
        onPeriodChange={(next) => {
          setPeriodMode(next.mode);
          setFilterMonth(next.month);
          setFilterYear(next.year);
        }}
        toolbar={(
          <>
            <ExportButton
              kpis={visibleKpis}
              userName={activeUser.full_name}
              deferAwardedUntilMonthEnd={!isReadOnly}
            />
            <button type="button" className="btn btn-secondary" onClick={() => void fetchKpis()} title="Reload" aria-label="Reload KPIs">
              <RefreshCw size={16} />
            </button>
          </>
        )}
        filterExtra={(
          <label className="emp-kpi-filter__search">
            <span>Search</span>
            <div className="emp-kpi-filter__search-box">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={kpiSearch}
                onChange={(e) => setKpiSearch(e.target.value)}
                placeholder="Search KPI name or description…"
                aria-label="Search KPIs"
              />
            </div>
          </label>
        )}
        footer={(
          <div className="emp-kpi-summary__meta">
            <div className="emp-kpi-summary__chip">
              <span>{periodMode === 'overall' ? 'All tasks' : 'Period tasks'}</span>
              <strong>{periodKpis.length}</strong>
            </div>
            <div className="emp-kpi-summary__chip">
              <span>Open</span>
              <strong>{activeOpenKpis.length}</strong>
            </div>
            {pausedOpenKpis.length > 0 ? (
              <div className="emp-kpi-summary__chip">
                <span>Paused</span>
                <strong>{pausedOpenKpis.length}</strong>
              </div>
            ) : null}
            <div className="emp-kpi-summary__chip">
              <span>In history</span>
              <strong>{historyKpis.length}</strong>
            </div>
          </div>
        )}
      />

      {!loading && kpis.length > 0 ? <CurrentMonthCompletedTasks kpis={kpis} /> : null}

      {loading && kpis.length === 0 ? (
        <div className="dash-loading">
          <RefreshCw size={36} className="animate-spin" style={{ animation: 'spin 1.5s linear infinite' }} />
        </div>
      ) : kpis.length === 0 ? (
        <div className="emp-kpi-empty glass-panel">
          <Target size={32} strokeWidth={1.5} />
          <h3>No KPIs assigned yet</h3>
          <p>When your manager assigns a task, it will show up here with weight, score, and dates.</p>
        </div>
      ) : listMode === 'open' && visibleKpis.length === 0 && historyKpis.length === 0 ? (
        <div className="emp-kpi-empty glass-panel">
          <Target size={32} strokeWidth={1.5} />
          <h3>No KPIs in this period</h3>
          <p>Try another month or year, switch to Overall, or clear the search.</p>
        </div>
      ) : (
        <div className="emp-kpi-list">
          <div className="emp-kpi-list__head">
            <div>
              <p className="emp-kpi-list__eyebrow">
                {listMode === 'history' ? 'Archive' : 'Active'}
              </p>
              <h3>
                {listMode === 'history'
                  ? periodMode === 'overall'
                    ? 'Assigned Task History'
                    : `History · ${selectedLabel}`
                  : periodMode === 'overall'
                    ? 'All assigned tasks'
                    : `Tasks · ${selectedLabel}`}
              </h3>
              <p>
                {listMode === 'history'
                  ? 'Completed and approved tasks for you only, grouped by month. Use Overall / Month / Year above to filter.'
                  : `Each card shows that task’s KPI weightage (0–${KPI_WEIGHT_CAP}%). Completed tasks move to History with month, year, and date.`}
              </p>
            </div>
            <div className="emp-kpi-list__modes" role="tablist" aria-label="Open or history">
              <button
                type="button"
                role="tab"
                className={`emp-kpi-list__mode${listMode === 'open' ? ' emp-kpi-list__mode--active' : ''}`}
                aria-selected={listMode === 'open'}
                onClick={() => setListMode('open')}
              >
                Open ({activeOpenKpis.length}
                {pausedOpenKpis.length > 0 ? ` · ${pausedOpenKpis.length} paused` : ''})
              </button>
              <button
                type="button"
                role="tab"
                className={`emp-kpi-list__mode${listMode === 'history' ? ' emp-kpi-list__mode--active' : ''}`}
                aria-selected={listMode === 'history'}
                onClick={() => setListMode('history')}
              >
                History ({historyKpis.length})
              </button>
            </div>
          </div>

          {listMode === 'history' ? (
            historyGroups.length === 0 ? (
              <div className="emp-kpi-empty glass-panel emp-kpi-empty--compact">
                <Target size={28} strokeWidth={1.5} />
                <h3>No completed KPIs yet</h3>
                <p>
                  When approved tasks finish, they appear here monthly. Try Overall or another month/year.
                  After you redeem catalog or company gifts, requests are listed below.
                </p>
              </div>
            ) : (
              <AssignedTaskHistory
                groups={historyGroups}
                deferAwardedUntilMonthEnd={!isReadOnly}
                renderTask={(kpi) => {
                  const badge = kpiProgressBadge(kpi);
                  const penaltyLabel = formatLatePenaltyLabel(kpiScoringRule(kpi));
                  const historyDate = kpiCompletionTimestamp(kpi);
                  const awarded = displayedAwardedWeightage(kpi, {
                    deferUntilMonthEnd: !isReadOnly,
                  });
                  return (
                    <article
                      key={kpi.id}
                      data-nav-id={kpi.id}
                      className={`emp-kpi-item kpi-card--${badge.light} emp-kpi-item--history`}
                    >
                      <div className="emp-kpi-item__top">
                        <div className="emp-kpi-item__tags">
                          <span className="emp-kpi-item__cat">{kpiCategoryMeta(kpi.kpi_category).label}</span>
                          {penaltyLabel ? <span className="emp-kpi-item__rule">{penaltyLabel}</span> : null}
                          <span className="emp-kpi-item__scope">{fmtMonthYear(historyDate)}</span>
                        </div>
                        <span className={`kpi-traffic kpi-traffic--${badge.light}`}>{badge.label}</span>
                      </div>
                      <h3>{kpi.name}</h3>
                      <dl className="emp-kpi-facts">
                        <div>
                          <dt>KPI weightage</dt>
                          <dd>{(!isReadOnly && ownTaskWeightageHidden(kpi) ? 'Last day' : formatKpiWeight(kpi.weight))}</dd>
                        </div>
                        {awarded != null ? (
                          <div>
                            <dt>Awarded</dt>
                            <dd>{formatKpiWeight(awarded)}</dd>
                          </div>
                        ) : null}
                        <div>
                          <dt>Completed</dt>
                          <dd>{fmtFullDate(historyDate)}</dd>
                        </div>
                      </dl>
                      <div className="emp-kpi-history-meta">
                        <span>Month / year</span>
                        <strong>{fmtMonthYear(historyDate)}</strong>
                        <span>Date</span>
                        <strong>{fmtFullDate(historyDate)}</strong>
                      </div>
                      <KpiAssignmentDetails
                        kpi={kpi}
                        compact
                        recordAssigneeView={!isReadOnly}
                        onMarkedViewed={patchKpiViewed}
                      />
                      <KpiEvaluationBlock
                        kpi={kpi}
                        compact
                        mode={isReadOnly ? 'manager' : 'employee'}
                        onUpdated={(patch) => {
                          patchKpi(kpi.id, patch);
                        }}
                      />
                    </article>
                  );
                }}
              />
            )
          ) : listedKpis.length === 0 && pausedOpenKpis.length === 0 ? (
            <div className="emp-kpi-empty glass-panel emp-kpi-empty--compact">
              <Target size={28} strokeWidth={1.5} />
              <h3>No open KPIs</h3>
              <p>
                {visibleKpis.length === 0
                  ? 'Try another month or year, switch to Overall, or clear the search.'
                  : 'All tasks in this period are complete — open History to review them.'}
              </p>
            </div>
          ) : (
            <>
              {listedKpis.length === 0 ? (
                <div className="emp-kpi-empty glass-panel emp-kpi-empty--compact">
                  <PauseCircle size={28} strokeWidth={1.5} />
                  <h3>No active tasks</h3>
                  <p>Paused tasks are listed below. Progress stays locked until they are resumed.</p>
                </div>
              ) : (
                listedKpis.map((kpi) => {
                  const badge = kpiProgressBadge(kpi);
                  const complete = kpi.completion_status === 'completed';
                  const awaitingReview = kpi.completion_status === 'pending_review';
                  const latePenalized = isKpiLatePenaltyApplied(kpi);
                  const penaltyLabel = formatLatePenaltyLabel(kpiScoringRule(kpi));
                  const awarded = complete
                    ? displayedAwardedWeightage(kpi, { deferUntilMonthEnd: !isReadOnly })
                    : null;
                  return (
                    <article
                      key={kpi.id}
                      data-nav-id={kpi.id}
                      className={`emp-kpi-item kpi-card--${badge.light}${awaitingReview ? ' emp-kpi-item--review' : ''}`}
                    >
                      <div className="emp-kpi-item__top">
                        <div className="emp-kpi-item__tags">
                          <span className="emp-kpi-item__cat">{kpiCategoryMeta(kpi.kpi_category).label}</span>
                          {penaltyLabel ? <span className="emp-kpi-item__rule">{penaltyLabel}</span> : null}
                          {periodMode !== 'overall' && (
                            <span className="emp-kpi-item__scope">{selectedLabel}</span>
                          )}
                        </div>
                        <span className={`kpi-traffic kpi-traffic--${badge.light}`}>{badge.label}</span>
                      </div>
                      <h3>{kpi.name}</h3>
                      <dl className="emp-kpi-facts">
                        <div>
                          <dt>KPI weightage</dt>
                          <dd>{(!isReadOnly && ownTaskWeightageHidden(kpi) ? 'Last day' : formatKpiWeight(kpi.weight))}</dd>
                        </div>
                        {awarded != null ? (
                          <div>
                            <dt>Awarded</dt>
                            <dd>{formatKpiWeight(awarded)}</dd>
                          </div>
                        ) : null}
                        <div>
                          <dt>Dates</dt>
                          <dd>{dateRange(kpi.start_date, kpi.end_date)}</dd>
                        </div>
                      </dl>
                      <div className="emp-kpi-detail">
                        <div className="emp-kpi-detail__row">
                          <span>Timing</span>
                          <strong>
                            {!complete
                              ? awaitingReview
                                ? 'Submitted — waiting for review'
                                : 'Open — mark Complete to submit for review'
                              : latePenalized
                                ? 'Completed after due date (late penalty applied)'
                                : 'Completed on time'}
                          </strong>
                        </div>
                        {awarded != null ? (
                          <div className="emp-kpi-detail__row">
                            <span>Awarded</span>
                            <strong>
                              {`${formatKpiWeight(awarded)} of ${(!isReadOnly && ownTaskWeightageHidden(kpi) ? 'Last day' : formatKpiWeight(kpi.weight))} weightage`}
                            </strong>
                          </div>
                        ) : null}
                      </div>
                      <KpiAssignmentDetails
                        kpi={kpi}
                        compact
                        recordAssigneeView={!isReadOnly}
                        onMarkedViewed={patchKpiViewed}
                      />
                      <p className="kpi-score-line">
                        {complete
                          ? (awarded != null
                            ? `Awarded ${formatKpiWeight(awarded)}`
                            : 'Awarded weightage posts on the last day of the month')
                          : awaitingReview
                            ? 'Submitted — awaiting review'
                            : `Assigned weightage ${(!isReadOnly && ownTaskWeightageHidden(kpi) ? 'Last day' : formatKpiWeight(kpi.weight))}`}
                      </p>
                      <KpiEvaluationBlock
                        kpi={kpi}
                        compact
                        mode={isReadOnly ? 'manager' : 'employee'}
                        onUpdated={(patch) => {
                          patchKpi(kpi.id, patch);
                        }}
                      />
                    </article>
                  );
                })
              )}

              {pausedOpenKpis.length > 0 ? (
                <section className="emp-kpi-paused-section" aria-label="Paused tasks">
                  <div className="emp-kpi-paused-section__head">
                    <p className="emp-kpi-paused-section__eyebrow">
                      <PauseCircle size={14} aria-hidden="true" />
                      Paused
                    </p>
                    <h4>On hold ({pausedOpenKpis.length})</h4>
                    <p>These tasks are not active. Progress is locked until your manager, admin, or HR resumes them.</p>
                  </div>
                  {pausedOpenKpis.map((kpi) => {
                    const badge = kpiProgressBadge(kpi);
                    const penaltyLabel = formatLatePenaltyLabel(kpiScoringRule(kpi));
                    return (
                      <article
                        key={kpi.id}
                        data-nav-id={kpi.id}
                        className={`emp-kpi-item kpi-card--${badge.light} emp-kpi-item--paused`}
                      >
                        <div className="emp-kpi-item__top">
                          <div className="emp-kpi-item__tags">
                            <span className="emp-kpi-item__cat">{kpiCategoryMeta(kpi.kpi_category).label}</span>
                            <span className="emp-kpi-item__rule">Paused</span>
                            {penaltyLabel ? <span className="emp-kpi-item__rule">{penaltyLabel}</span> : null}
                            {periodMode !== 'overall' && (
                              <span className="emp-kpi-item__scope">{selectedLabel}</span>
                            )}
                          </div>
                          <span className={`kpi-traffic kpi-traffic--${badge.light}`}>{badge.label}</span>
                        </div>
                        <h3>{kpi.name}</h3>
                        <dl className="emp-kpi-facts">
                          <div>
                            <dt>KPI weightage</dt>
                            <dd>{(!isReadOnly && ownTaskWeightageHidden(kpi) ? 'Last day' : formatKpiWeight(kpi.weight))}</dd>
                          </div>
                          <div>
                            <dt>Dates</dt>
                            <dd>{dateRange(kpi.start_date, kpi.end_date)}</dd>
                          </div>
                        </dl>
                        <KpiAssignmentDetails
                          kpi={kpi}
                          compact
                          recordAssigneeView={!isReadOnly}
                          onMarkedViewed={patchKpiViewed}
                        />
                        <p className="kpi-score-line">Paused — resume unlocks progress and may extend the due date</p>
                        <KpiEvaluationBlock
                          kpi={kpi}
                          compact
                          mode={isReadOnly ? 'manager' : 'employee'}
                          onUpdated={(patch) => {
                            patchKpi(kpi.id, patch);
                          }}
                        />
                      </article>
                    );
                  })}
                </section>
              ) : null}
            </>
          )}

          {listMode === 'history' && redemptions.length > 0 && (
            <section className="emp-kpi-redeem-history">
              <h3>Redeemed rewards</h3>
              <p>Gifts and catalog rewards you already requested. Open tasks and weightage stay on the Overview and Open tabs.</p>
              <ul>
                {redemptions.map((r) => (
                  <li key={r.id} data-nav-id={r.id}>
                    <div>
                      <strong>{r.rewards_catalog?.name || 'Reward'}</strong>
                      <span>{fmtFullDate(r.redeemed_at)} · {fmtMonthYear(r.redeemed_at)}</span>
                    </div>
                    <em>{r.status}</em>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      </div>
  );

  if (isReadOnly) {
    return (
      <div className="dashboard-with-mobile-nav emp-dash dashboard-with-mobile-nav--nested">
        <div className="glass-panel dash-view-banner mobile-banner-row">
          <div>
            <span className="dash-eyebrow" style={{ color: 'var(--color-warning)' }}>Manager View Mode</span>
            <h3>Viewing <strong>{activeUser.full_name}</strong></h3>
          </div>
          <button className="btn btn-secondary" onClick={onBackToLeaderboard}>
            Back to Leaderboard
          </button>
        </div>
        {kpiBoard}
      </div>
    );
  }

  return (
    <div className="admin-shell emp-dash">
      {!hideChangePassword && showChangePassword && (
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      )}

      <AdminSidebarNav
        groups={navGroups}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as typeof activeTab)}
        navOpen={navOpen}
        onNavOpenChange={setNavOpen}
        organizationName={activeUser.full_name}
        brandTitle="Scorr"
        brandSubtitle="Employee workspace"
        ariaLabel="Employee navigation"
        sidebarId="employee-sidebar"
      />

      {navOpen && (
        <div
          className="admin-shell__backdrop admin-shell__backdrop--visible"
          onClick={() => setNavOpen(false)}
          aria-hidden={false}
        />
      )}

      <div className="admin-shell__main">
        <header className="admin-shell__topbar">
          <AdminHamburgerButton
            open={navOpen}
            onClick={() => setNavOpen(!navOpen)}
            controlsId="employee-sidebar"
          />
          <div className="admin-shell__page-head">
            {pageIcon && <div className="admin-shell__page-icon">{pageIcon}</div>}
            <div>
              <p className="admin-shell__page-eyebrow">Employee</p>
              <h1 className="admin-shell__page-title">{pageTitle}</h1>
            </div>
          </div>
        </header>

        <div className="admin-shell__content">
          <div className="admin-shell__panel">
      <KeepPane show={activeTab === 'rewards' && !EMPLOYEE_REWARDS_HIDDEN}>
        <Suspense fallback={<TabFallback />}>
          <EmployeeRewardsPanel userId={activeUser.id} kpis={kpis} />
        </Suspense>
      </KeepPane>
      <KeepPane show={activeTab === 'attendance'}>
        <Suspense fallback={<TabFallback />}>
        <AttendanceLeavePanel profile={profile} mode={profile.role === 'manager' ? 'manager' : 'employee'} />
        </Suspense>
      </KeepPane>
      <KeepPane show={activeTab === 'dailyReport'}>
        <Suspense fallback={<TabFallback />}>
          <DailyWorkReportPanel profile={profile} />
        </Suspense>
      </KeepPane>
      <KeepPane show={activeTab === 'scoreWeightage'}>
        <Suspense fallback={<TabFallback />}>
          <ScoreWeightagePanel profile={activeUser} />
        </Suspense>
      </KeepPane>
      <KeepPane show={activeTab === 'settings'}>
        <Suspense fallback={<TabFallback />}>
        <div className="app-settings-stack">
          <PrivacyPolicyLink />
          <BackupCodesLowBanner />
          {!hideChangePassword && (
            <div className="app-settings-block">
              <button type="button" className="btn btn-secondary" onClick={() => setShowChangePassword(true)}>
                <KeyRound size={16} /> Change password
              </button>
            </div>
          )}
          <AttendanceNotificationSetting />
          <details className="app-settings-block" open>
            <summary>Automatic check-in</summary>
            <AutoAttendanceSavePanel />
          </details>
          <details className="app-settings-block" open>
            <summary>Account security (2FA recovery)</summary>
            <AccountSecurityPanel fullName={activeUser.full_name} />
          </details>
        </div>
        </Suspense>
      </KeepPane>
      <KeepPane show={activeTab === 'kpis'}>
        {kpiBoard}
      </KeepPane>

          </div>
        </div>
      </div>
    </div>
  );
}
