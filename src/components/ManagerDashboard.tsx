import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { supabase } from '../lib/supabase';
import { Profile } from '../utils/kpiHelpers';
import { runOverdueKpiCheckOnce } from '../utils/overdueKpiCheck';
import Leaderboard from './Leaderboard';
import EmployeeDashboard from './EmployeeDashboard';
import { Users, KeyRound, Trophy, Settings, CalendarCheck, ClipboardList, BarChart2, FileText, Scale } from 'lucide-react';
import ChangePasswordModal from './ChangePasswordModal';
import PrivacyPolicyLink from './PrivacyPolicyLink';
import AdminSidebarNav, { findAdminNavIcon, type AdminNavGroup } from './AdminSidebarNav';
import AdminHamburgerButton from './AdminHamburgerButton';
import TabFallback from './TabFallback';
import KeepPane from './KeepPane';
import KpiWorkspace from './KpiWorkspace';
import { readSessionString, writeSessionString } from '../utils/persistedUiState';
import { useHistoryOverlay, useHistorySyncedTab } from '../utils/useHistoryNavigation';
import { isNativeApp } from '../utils/nativePlatform';
import { parseAppHash, writeAppHash } from '../utils/appHashRoute';
import '../styles/admin-dashboard.css';
import '../styles/manager-mobile.css';

const AdminOrgKpiPointsBoard = lazy(() => import('./AdminOrgKpiPointsBoard'));
const ManagerPersonalPanel = lazy(() => import('./ManagerPersonalPanel'));
const ManagerKpiConfig = lazy(() => import('./ManagerKpiConfig'));
const DailyWorkReportPanel = lazy(() => import('./DailyWorkReportPanel'));
const ManagerRewardsPanel = lazy(() => import('./ManagerRewardsPanel'));
const AttendanceLeavePanel = lazy(() => import('./AttendanceLeavePanel'));
const AdminLiveTracking = lazy(() => import('./AdminLiveTracking'));
const AccountSecurityPanel = lazy(() => import('./AccountSecurityPanel'));
const AutoAttendanceSavePanel = lazy(() => import('./AutoAttendanceSavePanel'));
const AttendanceNotificationSetting = lazy(() => import('./AttendanceNotificationSetting'));
const BackupCodesLowBanner = lazy(() => import('./BackupCodesLowBanner'));
const ScoreWeightagePanel = lazy(() => import('./ScoreWeightagePanel'));

type ManagerTab = 'mine' | 'employees' | 'kpis' | 'attendance' | 'rewards' | 'dailyReport' | 'settings' | 'scoreWeightage';

const MANAGER_TAB_KEY = 'scorr-manager-active-tab';
const MANAGER_TABS: ManagerTab[] = ['mine', 'employees', 'kpis', 'attendance', 'rewards', 'dailyReport', 'scoreWeightage', 'settings'];

function initialManagerTab(): ManagerTab {
  const fromHash = parseAppHash()?.tab;
  const raw = (fromHash && MANAGER_TABS.includes(fromHash as ManagerTab) ? fromHash : null)
    ?? readSessionString(MANAGER_TAB_KEY);
  if (raw && MANAGER_TABS.includes(raw as ManagerTab)) return raw as ManagerTab;
  return 'mine';
}

interface ManagerDashboardProps {
  profile: Profile;
  organizationName?: string | null;
}

function getManagerNavMeta(id: string): { label: string; description: string } {
  const map: Record<string, { label: string; description: string }> = {
    mine: { label: 'My KPIs', description: 'Tasks assigned to you.' },
    employees: { label: 'People', description: 'People who report to you.' },
    kpis: { label: 'Assign Task', description: 'Create and assign KPIs.' },
    attendance: { label: 'Attendance', description: 'Team leave and check-in.' },
    rewards: { label: 'Rewards', description: 'Company gifts for you and your team.' },
    dailyReport: { label: 'Daily report', description: 'Submit and review your daily work log.' },
    scoreWeightage: { label: 'Score weightage', description: 'Department mix and team scores.' },
    settings: { label: 'Settings', description: 'Password and account security.' },
  };
  return map[id] ?? { label: 'Manager', description: 'Team and personal workspace.' };
}

export default function ManagerDashboard({ profile, organizationName }: ManagerDashboardProps) {
  const [selectedEmployee, setSelectedEmployee] = useState<Profile | null>(null);
  const [pinnedEmployee, setPinnedEmployee] = useState<Profile | null>(null);
  const [activeTab, setActiveTab] = useState<ManagerTab>(() => initialManagerTab());
  const [alertCount, setAlertCount] = useState(0);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [kpiNavState, setKpiNavState] = useState<{
    desk?: 'assign' | 'library' | 'board';
    userId?: string;
    kpiId?: string;
  } | null>(null);
  const [mineFocusKpiId, setMineFocusKpiId] = useState<string | null>(null);
  const [attendanceNavState, setAttendanceNavState] = useState<{ leaveId?: string; userId?: string } | null>(null);
  const [rewardsNavState, setRewardsNavState] = useState<{
    awardId?: string;
    redemptionId?: string;
    search?: string;
  } | null>(null);

  useEffect(() => {
    writeSessionString(MANAGER_TAB_KEY, activeTab);
    if (activeTab !== 'attendance') writeAppHash(activeTab);
    else {
      const sub = parseAppHash()?.sub;
      writeAppHash('attendance', sub);
    }
  }, [activeTab]);

  useHistorySyncedTab(activeTab, setActiveTab, {
    key: 'scorr-manager-tab',
    trapAtRoot: !isNativeApp(),
  });
  useHistoryOverlay(Boolean(selectedEmployee), () => setSelectedEmployee(null), {
    key: 'scorr-manager-employee',
  });

  useEffect(() => {
    const openTab = (e: Event) => {
      const detail = (e as CustomEvent<{
        tab?: string;
        search?: string;
        kpiId?: string;
        userId?: string;
        leaveId?: string;
        awardId?: string;
        redemptionId?: string;
        desk?: 'assign' | 'library' | 'board';
      }>).detail;
      const next = detail?.tab;
      if (!next || !MANAGER_TABS.includes(next as ManagerTab)) return;
      if (next === 'kpis') {
        setKpiNavState({
          desk: detail.desk || (detail.kpiId || detail.userId ? 'board' : 'assign'),
          userId: detail.userId,
          kpiId: detail.kpiId,
        });
      }
      if (next === 'mine' && detail.kpiId) {
        setMineFocusKpiId(detail.kpiId);
      }
      if (next === 'attendance') {
        setAttendanceNavState({ leaveId: detail.leaveId, userId: detail.userId });
      }
      if (next === 'rewards') {
        setRewardsNavState({
          awardId: detail.awardId,
          redemptionId: detail.redemptionId,
          search: detail.search,
        });
      }
      setSelectedEmployee(null);
      setActiveTab(next as ManagerTab);
      setNavOpen(false);
    };
    window.addEventListener('scorr-open-manager-tab', openTab);
    return () => window.removeEventListener('scorr-open-manager-tab', openTab);
  }, []);

  useEffect(() => {
    const fetchAlerts = async () => {
      runOverdueKpiCheckOnce();
      const { count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', profile.id)
        .in('type', ['alert', 'escalation'])
        .eq('is_read', false);

      setAlertCount(count || 0);
    };

    void fetchAlerts();

    const subscription = supabase
      .channel(`manager-alerts:${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${profile.id}` },
        () => { void fetchAlerts(); },
      )
      .subscribe();

    return () => { supabase.removeChannel(subscription); };
  }, [profile.id]);

  const handleSelectEmployee = (employeeProfile: Profile) => {
    setSelectedEmployee(employeeProfile);
  };

  const handleBackToLeaderboard = () => {
    setSelectedEmployee(null);
  };

  if (selectedEmployee && selectedEmployee.id !== pinnedEmployee?.id) {
    setPinnedEmployee(selectedEmployee);
  }

  const navGroups = useMemo<AdminNavGroup[]>(() => [
    {
      label: 'Menu',
      items: [
        { id: 'mine', label: 'My KPIs', icon: <BarChart2 size={16} /> },
        { id: 'kpis', label: 'Assign Task', icon: <ClipboardList size={16} /> },
        { id: 'employees', label: 'People', icon: <Users size={16} />, badge: alertCount },
        { id: 'attendance', label: 'Attendance', icon: <CalendarCheck size={16} /> },
        { id: 'rewards', label: 'Rewards', icon: <Trophy size={16} /> },
        { id: 'dailyReport', label: 'Daily report', icon: <FileText size={16} /> },
        { id: 'scoreWeightage', label: 'Score weightage', icon: <Scale size={16} /> },
        { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
      ],
    },
  ], [alertCount]);
  const pageMeta = getManagerNavMeta(activeTab);
  const pageIcon = findAdminNavIcon(navGroups, activeTab);

  return (
    <>
    <KeepPane show={!selectedEmployee}>
    <div className="admin-shell mgr-dash">
      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}

      <AdminSidebarNav
        groups={navGroups}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as ManagerTab)}
        navOpen={navOpen}
        onNavOpenChange={setNavOpen}
        organizationName={organizationName}
        brandTitle={organizationName?.trim() || 'Scorr'}
        brandSubtitle="Manager workspace"
        ariaLabel="Manager navigation"
        sidebarId="manager-sidebar"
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
            controlsId="manager-sidebar"
          />
          <div className="admin-shell__page-head">
            {pageIcon && (
              <div className="admin-shell__page-icon">{pageIcon}</div>
            )}
            <div>
              <p className="admin-shell__page-eyebrow">Manager console</p>
              <h1 className="admin-shell__page-title">{pageMeta.label}</h1>
              <p className="admin-shell__page-desc">{pageMeta.description}</p>
            </div>
          </div>
        </header>

        <div className="admin-shell__content">
          <div className="admin-shell__panel">
        <KeepPane show={activeTab === 'mine'}>
          <Suspense fallback={<TabFallback />}>
          <ManagerPersonalPanel profile={profile} focusKpiId={mineFocusKpiId} />
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'employees'}>
          <Suspense fallback={<TabFallback />}>
          <Leaderboard managerId={profile.id} onSelectEmployee={handleSelectEmployee} />
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'kpis'}>
          <Suspense fallback={<TabFallback />}>
          <KpiWorkspace
            panes={[
              {
                id: 'tasks',
                label: 'Tasks',
                hint: 'Create a KPI, then assign it to someone in your department.',
                content: (
                  <ManagerKpiConfig
                    assignerId={profile.id}
                    managerDepartmentId={profile.department_id}
                    hideChrome
                    initialDesk={kpiNavState?.desk}
                    initialUserId={kpiNavState?.userId}
                    initialKpiId={kpiNavState?.kpiId}
                  />
                ),
              },
              { id: 'points', label: 'People', hint: 'Weightage and KPI scores for each person.', content: <AdminOrgKpiPointsBoard variant="manager" managerProfile={profile} /> },
            ]}
          />
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'rewards'}>
          <Suspense fallback={<TabFallback />}>
          <ManagerRewardsPanel
            managerId={profile.id}
            initialAwardId={rewardsNavState?.awardId}
            initialRedemptionId={rewardsNavState?.redemptionId}
            initialSearch={rewardsNavState?.search}
          />
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'attendance'}>
          <Suspense fallback={<TabFallback />}>
          <div className="app-page-stack">
            <AttendanceLeavePanel
              profile={profile}
              mode="manager"
              initialLeaveId={attendanceNavState?.leaveId}
              initialUserId={attendanceNavState?.userId}
            />
            <details className="app-settings-block">
              <summary>Live tracking</summary>
              <AdminLiveTracking mode="manager" profile={profile} />
            </details>
          </div>
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'dailyReport'}>
          <Suspense fallback={<TabFallback />}>
          <DailyWorkReportPanel profile={profile} />
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'scoreWeightage'}>
          <Suspense fallback={<TabFallback />}>
          <ScoreWeightagePanel profile={profile} />
          </Suspense>
        </KeepPane>
        <KeepPane show={activeTab === 'settings'}>
          <Suspense fallback={<TabFallback />}>
          <div className="app-settings-stack">
            <PrivacyPolicyLink />
            <BackupCodesLowBanner onOpenSettings={() => setActiveTab('settings')} />
            <div className="app-settings-block">
              <button type="button" className="btn btn-secondary" onClick={() => setShowChangePassword(true)}>
                <KeyRound size={16} /> Change password
              </button>
            </div>
            <AttendanceNotificationSetting />
            <details className="app-settings-block" open>
              <summary>Automatic check-in</summary>
              <AutoAttendanceSavePanel />
            </details>
            <details className="app-settings-block" open>
              <summary>Account security (2FA recovery)</summary>
              <AccountSecurityPanel fullName={profile.full_name} />
            </details>
          </div>
          </Suspense>
        </KeepPane>
          </div>
        </div>
      </div>
    </div>
    </KeepPane>
    <KeepPane show={Boolean(selectedEmployee)}>
      {pinnedEmployee && (
        <EmployeeDashboard
          key={pinnedEmployee.id}
          profile={profile}
          readOnlyUser={pinnedEmployee}
          onBackToLeaderboard={handleBackToLeaderboard}
        />
      )}
    </KeepPane>
    </>
  );
}
