'use client';
import dynamic from 'next/dynamic';
import { useSmsNotifications } from '@/lib/use-sms-notifications';
import { useTradeInAlerts } from '@/lib/use-trade-in-alerts';
import { useManagerNoteAlerts } from '@/lib/use-manager-note-alerts';
import { useShowroomQuery } from '@/lib/use-showroom-query';
import { TradePriceBanner } from '@/components/customer/TradePriceBanner';
import { localDate, localDayRange } from '@/lib/dates';
import { dealershipSelection } from '@/lib/locations';
import { canOpenTab, isDepartmentRole } from '@/lib/navigation';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { MobileNav } from '@/components/layout/MobileNav';
import { BottomNav } from '@/components/layout/BottomNav';

import { AuthProvider, useAuth } from '@/lib/auth';
import { dashboardViewer, defaultDashboardParams, prefetchDashboardSummary, usePreparedDashboardSummaries, type DashboardName } from '@/lib/use-dashboard-summary';
import {
  leadApi,
  inventoryApi,
  appointmentApi,
  unifiedApi,
} from '@/lib/api';
import { Lead, Vehicle } from '@/lib/types';

const loading = () => <p role="status" className="p-4 text-sm text-slate-600">Loading view…</p>;
const DailyOversight = dynamic(() => import('@/components/views/DailyOversight').then(module => module.DailyOversight), { loading });
const MySalesDay = dynamic(() => import('@/components/views/SalesWorkspace').then(module => module.MySalesDay), { loading });
const TeamActivity = dynamic(() => import('@/components/views/SalesWorkspace').then(module => module.TeamActivity), { loading });
const AppraisalCentre = dynamic(() => import('@/components/views/AppraisalCentre').then(module => module.AppraisalCentre), { loading });
const PulseDashboard = dynamic(() => import('@/components/views/SalesOperations').then(module => module.PulseDashboard), { loading });
const DeliveryCentre = dynamic(() => import('@/components/views/DeliveryCentreView').then(module => module.DeliveryCentreView), { loading });
const DepartmentDeliveries = dynamic(() => import('@/components/views/DepartmentDeliveries').then(module => module.DepartmentDeliveries), { loading });
const DealerPrincipalDashboard = dynamic(() => import('@/components/dp/DealerPrincipalDashboard').then(module => module.DealerPrincipalDashboard), { loading });
const TodayView = dynamic(() => import('@/components/views/TodayView').then(module => module.TodayView), { loading });
const LeadsView = dynamic(() => import('@/components/views/LeadsView').then(module => module.LeadsView), { loading });
const InventoryView = dynamic(() => import('@/components/views/InventoryView').then(module => module.InventoryView), { loading });
const ActionItemsView = dynamic(() => import('@/components/views/ActionItemsView').then(module => module.ActionItemsView), { loading });
const CalendarView = dynamic(() => import('@/components/views/CalendarView').then(module => module.CalendarView), { loading });
const RooftopsView = dynamic(() => import('@/components/views/RooftopsView').then(module => module.RooftopsView), { loading });
const StaffView = dynamic(() => import('@/components/views/StaffView').then(module => module.StaffView), { loading });
const FeedLogsView = dynamic(() => import('@/components/views/FeedLogsView').then(module => module.FeedLogsView), { loading });
const Customer360Modal = dynamic(() => import('@/components/modals/Customer360Modal').then(module => module.Customer360Modal));
const VehicleDetailModal = dynamic(() => import('@/components/modals/VehicleDetailModal').then(module => module.VehicleDetailModal));
const AddProspectModal = dynamic(() => import('@/components/modals/AddProspectModal').then(module => module.AddProspectModal));
const BookTestDriveModal = dynamic(() => import('@/components/modals/BookTestDriveModal').then(module => module.BookTestDriveModal));
const NotificationCenterModal = dynamic(() => import('@/components/modals/NotificationCenterModal').then(module => module.NotificationCenterModal));

export default function SalesFloorPage() {
  return <AuthProvider><BooranSalesFloorApp /></AuthProvider>;
}

function BooranSalesFloorApp() {
  const { user, locations, locationsError, reloadLocations } = useAuth();
  const role = user?.role || 'sales_consultant';
  const salesOnly = role === 'sales_consultant';
  const departmentRole = isDepartmentRole(role) ? role : null;
  const fallbackTab = departmentRole ? 'deliveries' : 'today';
  const showNotifications = Boolean(user) && !departmentRole && role !== 'contractor';

  // Navigation & Scope
  const [managerAnalytics, setManagerAnalytics] = useState(false);
  const [managerInventory, setManagerInventory] = useState(false);
  const initialTab = role === 'dealer_principal' ? 'dp' : fallbackTab;
  const [requestedTab, updateActiveTab] = useState(() => typeof window === 'undefined' ? initialTab : new URL(window.location.href).searchParams.get('tab') || initialTab);
  const activeTab = canOpenTab(requestedTab, role) ? requestedTab : fallbackTab;
  const [teamMember, setTeamMember] = useState<{ id: string; name: string } | null>(null);
  const setActiveTab = (tab: string, member?: { id: string; name: string }) => {
    const next = canOpenTab(tab, role) ? tab : fallbackTab;
    updateActiveTab(next);
    setTeamMember(member ?? null);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.pushState({}, '', url);
    document.getElementById('main-content')?.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const sync = () => {
      const tab = new URL(window.location.href).searchParams.get('tab') || (role === 'dealer_principal' ? 'dp' : fallbackTab);
      updateActiveTab(canOpenTab(tab, role) ? tab : fallbackTab);
      setTeamMember(null);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [role, fallbackTab]);
  const [requestedRooftop, updateSelectedRooftop] = useState('');
  const { scopes, defaultScope } = dealershipSelection(locations, user);
  const selectedRooftop = scopes.includes(requestedRooftop) ? requestedRooftop : defaultScope;
  const viewer = dashboardViewer(user);
  usePreparedDashboardSummaries(role === 'contractor' || isDepartmentRole(role) ? '' : viewer, scopes);
  useEffect(() => {
    if (!viewer || !selectedRooftop || role === 'contractor' || isDepartmentRole(role)) return;
    const names: DashboardName[] = ['today', 'dp', 'pulse'];
    const warm = (name: DashboardName) => prefetchDashboardSummary(name, viewer, defaultDashboardParams(name, selectedRooftop)).catch(() => {});
    const active = names.find(name => name === activeTab && canOpenTab(name, role));
    if (active) void warm(active);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      for (const name of names) {
        if (cancelled || document.visibilityState !== 'visible') break;
        if (name !== active && canOpenTab(name, role)) await warm(name);
      }
    }, 1500);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [activeTab, role, selectedRooftop, viewer]);
  const smsReplies = useSmsNotifications(selectedRooftop, showNotifications);
  const managerNotes = useManagerNoteAlerts(selectedRooftop, showNotifications ? user?.id || '' : '');
  const approvedTrades = useManagerNoteAlerts(selectedRooftop, showNotifications ? user?.id || '' : '', 'trade_valuation_approved');
  const assignments = useManagerNoteAlerts(selectedRooftop, showNotifications ? user?.id || '' : '', 'lead_assignment');
  const tradeAlerts = useTradeInAlerts(selectedRooftop, Boolean(user) && ['super_admin','manager','dealer_principal','general_manager','sales_manager'].includes(role));
  const [today, setToday] = useState(localDate);
  useEffect(() => {
    const sync = () => setToday(localDate());
    const timer = window.setInterval(sync, 60000);
    document.addEventListener('visibilitychange', sync);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', sync); };
  }, []);
  const [actionTarget, setActionTarget] = useState({ search: '', status: 'open', version: 0 });
  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);

  const showOverview = activeTab === 'today' && !salesOnly && managerInventory;
  const showPersonalDay = activeTab === 'today' && salesOnly;
  const todaysLists = showPersonalDay || showOverview ? selectedRooftop : null;
  const overviewLists = showOverview ? selectedRooftop : null;
  const loadLeads = useCallback((signal: AbortSignal) => leadApi.getLeads({ limit: 30, dealership: selectedRooftop, attention: 'true', notesPreview: 'true' }, { signal }), [selectedRooftop]);
  const loadVehicles = useCallback((signal: AbortSignal) => inventoryApi.getVehicles({ limit: 30, rooftop: selectedRooftop }, { signal }), [selectedRooftop]);
  const loadActions = useCallback((signal: AbortSignal) => inventoryApi.getActionItems({ limit: 30, rooftop: selectedRooftop }, { signal }), [selectedRooftop]);
  const loadAppointments = useCallback((signal: AbortSignal) => appointmentApi.getAppointments({ rooftop: selectedRooftop, limit: 30, ...localDayRange(today) }, { signal }), [selectedRooftop, today]);
  const loadSummary = useCallback((signal: AbortSignal) => unifiedApi.getSummary(selectedRooftop, { signal }), [selectedRooftop]);
  const leadQuery = useShowroomQuery(todaysLists, loadLeads);
  const vehicleQuery = useShowroomQuery(overviewLists, loadVehicles);
  const actionQuery = useShowroomQuery(overviewLists, loadActions);
  const appointmentQuery = useShowroomQuery(todaysLists === null ? null : JSON.stringify([todaysLists, today]), loadAppointments);
  const summaryQuery = useShowroomQuery(departmentRole ? null : selectedRooftop, loadSummary);
  const { data: leads = [] } = leadQuery;
  const { data: vehicles = [] } = vehicleQuery;
  const { data: actionItems = [] } = actionQuery;
  const { data: appointments = [] } = appointmentQuery;
  const { data: unifiedSummary } = summaryQuery;
  const dashboardQueries = [leadQuery, vehicleQuery, actionQuery, appointmentQuery];
  const loadError = [...dashboardQueries, summaryQuery].some(query => query.error);
  const retryLoads = () => [...dashboardQueries, summaryQuery].forEach(query => { if (query.error) query.refresh(); });
  const showroomReadKey = `booran:showroom-alerts:${JSON.stringify([user?.id, selectedRooftop])}`;
  const [showroomRead, setShowroomRead] = useState<{ key: string; counts: Record<string, number> } | null>(null);
  useEffect(() => {
    try {
      const counts = JSON.parse(window.localStorage.getItem(showroomReadKey) || '{}');
      setShowroomRead({ key: showroomReadKey, counts: counts || {} });
    } catch {
      setShowroomRead({ key: showroomReadKey, counts: {} });
    }
  }, [showroomReadKey]);
  const showroomCounts = {
    'new-leads': unifiedSummary?.crm.newLeads || 0,
    'open-actions': unifiedSummary?.inventory.openActionItems || 0,
    'aging-stock': unifiedSummary?.inventory.agingOver90Days || 0,
  };
  const acknowledged = showroomRead?.key === showroomReadKey ? showroomRead.counts : {};
  const unreadShowroom = (id: keyof typeof showroomCounts) => acknowledged[id] === showroomCounts[id] ? 0 : showroomCounts[id];
  const showroomSummary = !salesOnly && unifiedSummary ? {
    ...unifiedSummary,
    crm: { ...unifiedSummary.crm, newLeads: unreadShowroom('new-leads') },
    inventory: { ...unifiedSummary.inventory, openActionItems: unreadShowroom('open-actions'), agingOver90Days: unreadShowroom('aging-stock') },
  } : null;
  const readShowroomAlerts = (id?: string) => {
    if (id && !Object.hasOwn(showroomCounts, id)) return;
    const counts = { ...acknowledged,
      ...(id ? { [id]: showroomCounts[id as keyof typeof showroomCounts] } : showroomCounts) };
    try { window.localStorage.setItem(showroomReadKey, JSON.stringify(counts)); } catch {}
    setShowroomRead({ key: showroomReadKey, counts });
  };

  // Modals
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [replyLeadId, setReplyLeadId] = useState('');
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [bookDriveLead, setBookDriveLead] = useState<Lead | null>(null);
  const [isBookDriveOpen, setIsBookDriveOpen] = useState<boolean>(false);
  const [isAddProspectOpen, setIsAddProspectOpen] = useState<boolean>(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState<boolean>(false);

  const notificationVersion = useRef(0);
  const setSelectedRooftop = (rooftop: string) => {
    const next = scopes.includes(rooftop) ? rooftop : defaultScope;
    if (next === selectedRooftop) return;
    ++notificationVersion.current; setIsNotificationsOpen(false);
    updateSelectedRooftop(next);
  };

  // Handle lead update from modal
  const handleLeadUpdated = (updatedLead: Lead) => {
    if (updatedLead.status === 'lost') {
      leadQuery.update((prev) => (prev || []).filter((l) => l._id !== updatedLead._id));
    } else {
      leadQuery.update((prev) =>
        (prev || []).map((l) => (l._id === updatedLead._id ? { ...l, ...updatedLead } : l))
      );
    }
    setSelectedLead((current) => current?._id === updatedLead._id ? updatedLead : current);
  };

  // Handle vehicle update from modal
  const handleVehicleUpdated = (updatedVehicle: Vehicle) => {
    vehicleQuery.update((prev) =>
      (prev || []).map((v) => (v._id === updatedVehicle._id ? { ...v, ...updatedVehicle } : v))
    );
    setSelectedVehicle((current) => current?._id === updatedVehicle._id ? updatedVehicle : current);
  };

  return (
    <div className="app-shell flex w-full bg-[#f4f5f7] text-slate-900 overflow-hidden font-sans">
      <a href="#main-content" className="skip-link">Skip to content</a>
      {/* Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        role={role}
        selectedRooftop={selectedRooftop}
        setSelectedRooftop={setSelectedRooftop}
        leadsCount={unifiedSummary?.crm?.totalLeads ?? 0}
        newLeadsCount={unifiedSummary?.crm?.newLeads ?? 0}
        inventoryCount={unifiedSummary?.inventory?.totalVehicles ?? 0}
        actionItemsCount={unifiedSummary?.inventory?.openActionItems ?? 0}
      />

      {/* Main Content Area */}
      <div className="app-content flex-1 flex flex-col overflow-hidden min-w-0">
        <Header selectedRooftop={selectedRooftop}
          unreadNotifications={Boolean(assignments.total || managerNotes.total || approvedTrades.total || tradeAlerts.total || showroomSummary?.crm.newLeads || showroomSummary?.inventory.openActionItems || showroomSummary?.inventory.agingOver90Days)}
          unreadSmsReplies={smsReplies.feed?.unreadCount || 0}
          role={role}
          onOpenMobileNav={() => setIsMobileNavOpen(true)}
          onOpenNotifications={showNotifications ? () => { ++notificationVersion.current; smsReplies.refresh(); managerNotes.refresh(); approvedTrades.refresh(); assignments.refresh(); setIsNotificationsOpen(true); } : undefined}
          onSelectLead={(l) => setSelectedLead(l)}
          onSelectVehicle={(v) => setSelectedVehicle(v)}
          onSelectAction={(item) => { setActionTarget((previous) => ({ search: item.stockNumber || item.vehicleTitle || '', status: item.status, version: previous.version + 1 })); setActiveTab('action-items'); }}
          onOpenAddProspect={departmentRole ? undefined : () => setIsAddProspectOpen(true)}
        />

        {/* View Container */}
        <main id="main-content" tabIndex={-1} className="app-main flex-1 overflow-x-hidden">
          {showNotifications && user?.canAllocate && <TradePriceBanner key={user.id} />}
          {assignments.total > 0 && <section aria-label="Assigned to you" className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-950">
            <div role="status" className="min-w-0 break-words text-sm">
              <p className="font-bold">{assignments.total === 1 ? '1 new assignment' : `${assignments.total} new assignments`} for you</p>
              {assignments.items[0]?.customer && <p className="mt-1">{assignments.items[0].title} · {assignments.items[0].customer}</p>}
            </div>
            <button type="button" className="min-h-11 rounded-lg bg-blue-800 px-3 text-sm font-bold text-white" onClick={() => { assignments.refresh(); setIsNotificationsOpen(true); }}>Review assignments</button>
          </section>}
          {managerNotes.total > 0 && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900"><span>{managerNotes.total} unread manager note {managerNotes.total === 1 ? 'change' : 'changes'} on your customers.</span><button type="button" className="min-h-11 font-bold underline" onClick={() => { managerNotes.refresh(); setIsNotificationsOpen(true); }}>Review manager notes</button></div>}
          {locationsError && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-800">{locationsError}<button onClick={reloadLocations} className="font-bold underline">Retry dealerships</button></div>}
          {dashboardQueries.some(query => query.isLoading) && <p role="status" className="mx-auto mb-4 max-w-screen-xl text-sm text-slate-500">Loading showroom data...</p>}
          {loadError && <div role="alert" className="mx-auto mb-4 flex max-w-screen-xl flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Some showroom data could not be loaded.<button onClick={retryLoads} className="font-bold underline">Retry</button></div>}
          {activeTab === 'today' && salesOnly && <MySalesDay rooftop={selectedRooftop} leads={leads} appointments={appointments}
            onOpenLead={setSelectedLead} onOpenSms={lead=>{setReplyLeadId(lead._id);setSelectedLead(lead);}} onBookAppointment={lead=>{setBookDriveLead(lead);setIsBookDriveOpen(true);}} onNavigate={setActiveTab} />}
          {activeTab === 'today' && !salesOnly && (<>
            <DailyOversight key={selectedRooftop} rooftop={selectedRooftop} onOpenLead={setSelectedLead} onOpenSms={lead=>{setReplyLeadId(lead._id);setSelectedLead(lead);}} />
            <details className="mt-4 rounded-2xl border bg-white p-4" onToggle={event=>setManagerAnalytics(event.currentTarget.open)}><summary className="cursor-pointer font-semibold text-slate-700">CRM analytics & pipeline</summary>{managerAnalytics && <PulseDashboard key={'crm-'+selectedRooftop} rooftop={selectedRooftop} onOpenLead={setSelectedLead} onOpenSms={lead=>{setReplyLeadId(lead._id);setSelectedLead(lead);}} onBookAppointment={lead=>{setBookDriveLead(lead);setIsBookDriveOpen(true);}} />}</details>
            <details open={managerInventory} className="mt-4 rounded-2xl border border-slate-200 bg-white p-4" onToggle={event=>setManagerInventory(event.currentTarget.open)}><summary className="cursor-pointer font-semibold text-slate-700">Team activity & inventory overview</summary>
            {managerInventory && <TodayView
              leads={leads}
              vehicles={vehicles}
              actionItems={actionItems}
              appointments={appointments}
              selectedRooftop={selectedRooftop}
              onSelectLead={(l) => setSelectedLead(l)}
              onSelectVehicle={(v) => setSelectedVehicle(v)}
              onOpenBookDrive={(l) => {
                setBookDriveLead(l || null);
                setIsBookDriveOpen(true);
              }}
              onOpenAddProspect={() => setIsAddProspectOpen(true)}
              onNavigateTab={(tab) => setActiveTab(tab)}
              stats={unifiedSummary}
              afterBanner={user?.canAllocate && <>
                <TeamActivity rooftop={selectedRooftop} onOpenLeads={member => setActiveTab('leads', member)}
                  onOpenCalendar={member => setActiveTab('calendar', member)} />
              </>}
            />}</details>
          </>)}

          {activeTab === 'leads' && (
            <LeadsView
              onRooftopChange={setSelectedRooftop}
              initialLeads={leads}
              selectedRooftop={selectedRooftop}
              assignedStaff={user?.canAllocate ? teamMember : null}
              onClearStaff={() => setTeamMember(null)}
              onSelectLead={(l) => setSelectedLead(l)}
              onOpenBookDrive={(l) => {
                setBookDriveLead(l || null);
                setIsBookDriveOpen(true);
              }}
              onOpenAddProspect={() => setIsAddProspectOpen(true)}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              onRooftopChange={setSelectedRooftop}
              initialVehicles={vehicles}
              selectedRooftop={selectedRooftop}
              onSelectVehicle={(v) => setSelectedVehicle(v)}
            />
          )}

          {activeTab === 'action-items' && (
            <ActionItemsView key={actionTarget.version}
              initialSearch={actionTarget.search}
              initialStatus={actionTarget.status}
              onRooftopChange={setSelectedRooftop}
              initialItems={actionItems}
              selectedRooftop={selectedRooftop}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView selectedRooftop={selectedRooftop}
              appointments={appointments}
              assignedStaff={user?.canAllocate ? teamMember : null}
              onClearStaff={() => setTeamMember(null)}
              onOpenBookDrive={departmentRole ? undefined : () => {
                setBookDriveLead(null);
                setIsBookDriveOpen(true);
              }}
            />
          )}

          {activeTab === 'rooftops' && <RooftopsView selectedRooftop={selectedRooftop} onSelectRooftopFilter={(rooftop) => { setSelectedRooftop(rooftop); setActiveTab('inventory'); }} />}

          {activeTab === 'staff' && <StaffView selectedRooftop={selectedRooftop} onRooftopChange={setSelectedRooftop} />}

          {activeTab === 'appraisals' && <AppraisalCentre key={selectedRooftop} rooftop={selectedRooftop} />}
          {activeTab === 'pulse' && <PulseDashboard key={selectedRooftop} rooftop={selectedRooftop} onOpenLead={setSelectedLead} onOpenSms={lead=>{setReplyLeadId(lead._id);setSelectedLead(lead);}} onBookAppointment={lead=>{setBookDriveLead(lead);setIsBookDriveOpen(true);}} />}
          {activeTab === 'dp' && <DealerPrincipalDashboard rooftop={selectedRooftop} onRooftopChange={setSelectedRooftop} onOpenLead={setSelectedLead} onOpenVehicle={setSelectedVehicle}/>}
          {activeTab === 'deliveries' && (departmentRole
            ? <DepartmentDeliveries key={selectedRooftop} rooftop={selectedRooftop} role={departmentRole} />
            : <DeliveryCentre key={selectedRooftop} rooftop={selectedRooftop} />)}
          {activeTab === 'feed-logs' && user?.role === 'super_admin' && <FeedLogsView />}
        </main>
      </div>

      {/* Global Modals */}
      {selectedLead && <Customer360Modal key={selectedLead?._id || 'closed'}
        lead={selectedLead}
        isOpen={!!selectedLead}
        onClose={() => { setSelectedLead(null); setReplyLeadId(''); }}
        focusMessages={Boolean(replyLeadId && replyLeadId === selectedLead?._id)}
        onLeadUpdated={handleLeadUpdated}
        onLeadMerged={primary => setSelectedLead(primary)}
        onOpenLead={target => { setReplyLeadId(''); setSelectedLead(target); }}
        onOpenBookDrive={(l) => {
          setBookDriveLead(l);
          setIsBookDriveOpen(true);
        }}
      />}

      {selectedVehicle && <VehicleDetailModal key={selectedVehicle?._id || 'closed'}
        vehicle={selectedVehicle}
        isOpen={!!selectedVehicle}
        onClose={() => setSelectedVehicle(null)}
        onVehicleUpdated={handleVehicleUpdated}
        onOpenLead={lead => { setSelectedVehicle(null); setSelectedLead(lead); }}
      />}

      {isAddProspectOpen && <AddProspectModal key={`${isAddProspectOpen}-${selectedRooftop}`}
        isOpen={isAddProspectOpen}
        onClose={() => setIsAddProspectOpen(false)}
        onOpenExisting={existing => { setIsAddProspectOpen(false); setSelectedLead(existing); }}
        onLeadCreated={(newLead) => {
          leadQuery.update((prev) => [newLead, ...(prev || [])]);
          setSelectedLead(newLead);
        }}
        defaultDealership={selectedRooftop !== 'All Locations' ? selectedRooftop : 'BYD South Morang'}
      />}

      {isBookDriveOpen && <BookTestDriveModal key={`${bookDriveLead?._id || 'new'}-${isBookDriveOpen}-${selectedRooftop}`}
        defaultDealership={selectedRooftop}
        lead={bookDriveLead}
        isOpen={isBookDriveOpen}
        onClose={() => setIsBookDriveOpen(false)}
      />}

      {isNotificationsOpen && <NotificationCenterModal key={selectedRooftop}
        summary={showroomSummary}
        isOpen={isNotificationsOpen}
        onClose={() => { ++notificationVersion.current; setIsNotificationsOpen(false); }}
        onNavigateTab={(tab) => setActiveTab(tab)}
        sms={smsReplies.feed} smsError={smsReplies.error} smsLoading={smsReplies.loading}
        unreadOnly={smsReplies.unreadOnly} onUnreadOnlyChange={smsReplies.setUnreadOnly}
        page={smsReplies.page} totalPages={smsReplies.totalPages} onPageChange={smsReplies.setPage}
        onRefresh={() => { smsReplies.refresh(); tradeAlerts.refresh(); managerNotes.refresh(); approvedTrades.refresh(); assignments.refresh(); }} onReadAll={smsReplies.readAll}
        onReadReply={smsReplies.read}
        onReadManagerNote={managerNotes.read}
        onReadTradeAlert={tradeAlerts.read}
        onReadShowroomAlert={readShowroomAlerts}
        onReadAllNotifications={async () => {
          const version = notificationVersion.current;
          try {
            await smsReplies.readAll(true);
          } finally {
            smsReplies.refresh();
            managerNotes.refresh();
            tradeAlerts.refresh();
            approvedTrades.refresh();
            assignments.refresh();
          }
          if (showroomSummary && version === notificationVersion.current) readShowroomAlerts();
        }}
        managerNotes={managerNotes.items} managerNoteTotal={managerNotes.total} managerNoteError={managerNotes.error}
        assignments={assignments}
        onOpenAssignment={async alert => {
          const version = ++notificationVersion.current;
          const result = await leadApi.getLead(alert.lead_id);
          if (version !== notificationVersion.current) return;
          if (!result.data) throw new Error('This customer is no longer assigned to you.');
          await assignments.read(alert._id);
          if (version !== notificationVersion.current) return;
          setSelectedLead(result.data);
          setIsNotificationsOpen(false);
        }}
        approvedTrades={approvedTrades.items} onReadApprovedTrade={approvedTrades.read}
        onOpenApprovedTrade={async alert => {
          if (!alert.appraisal_id) throw new Error('This appraisal is unavailable.');
          await approvedTrades.read(alert._id);
          window.location.assign(`/?tab=appraisals&appraisal=${encodeURIComponent(alert.appraisal_id)}`);
        }}
        onOpenManagerNote={async alert => {
          const version = ++notificationVersion.current;
          const result = await leadApi.getLead(alert.lead_id);
          if (version !== notificationVersion.current) return;
          if (!result.data) throw new Error('This customer is no longer available.');
          await managerNotes.read(alert._id);
          if (version !== notificationVersion.current) return;
          setSelectedLead(result.data); setIsNotificationsOpen(false);
        }}
        tradeAlerts={tradeAlerts.items} tradeError={tradeAlerts.error}
        onOpenTradeAlert={async alert => {
          const version = ++notificationVersion.current;
          const result = await leadApi.getLead(alert.lead_id);
          if (version !== notificationVersion.current) return;
          if (!result.data) throw new Error('This service customer is no longer available.');
          await tradeAlerts.read(alert._id);
          if (version !== notificationVersion.current) return;
          setSelectedLead(result.data); setIsNotificationsOpen(false);
        }}
        onOpenReply={async reply => {
          const version = ++notificationVersion.current;
          const result = await leadApi.getLead(reply.leadId);
          if (version !== notificationVersion.current) return;
          if (!result.data) throw new Error('This customer is no longer available. Refresh notifications.');
          await smsReplies.read(reply.id);
          if (version !== notificationVersion.current) return;
          setReplyLeadId(result.data._id); setSelectedLead(result.data); setIsNotificationsOpen(false);
        }}
      />}

      {/* Mobile Bottom Navigation Bar */}
      <BottomNav
        role={role}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenMore={() => setIsMobileNavOpen(true)}
        leadsCount={unifiedSummary?.crm?.totalLeads ?? 0}
        newLeadsCount={unifiedSummary?.crm?.newLeads ?? 0}
        inventoryCount={unifiedSummary?.inventory?.totalVehicles ?? 0}
        actionItemsCount={unifiedSummary?.inventory?.openActionItems ?? 0}
      />

      <MobileNav
        isOpen={isMobileNavOpen}
        onClose={() => setIsMobileNavOpen(false)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedRooftop={selectedRooftop}
        setSelectedRooftop={setSelectedRooftop}
        leadsCount={unifiedSummary?.crm?.totalLeads ?? 0}
        newLeadsCount={unifiedSummary?.crm?.newLeads ?? 0}
        inventoryCount={unifiedSummary?.inventory?.totalVehicles ?? 0}
        actionItemsCount={unifiedSummary?.inventory?.openActionItems ?? 0}
      />
    </div>
  );
}
