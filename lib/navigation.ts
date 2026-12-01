import type { AuthUser, DepartmentRole } from './auth';

const salesTabs = ['today', 'leads', 'calendar'];
const managementTabs = ['inventory', 'action-items', 'rooftops', 'staff', 'deliveries', 'pulse', 'dp'];
const departmentTabs: Record<DepartmentRole, string[]> = {
  admin: ['deliveries', 'inventory', 'calendar'],
  finance: ['deliveries', 'inventory'],
  aftermarket: ['deliveries'],
  fleet: ['deliveries', 'inventory'],
};

export function isDepartmentRole(role: AuthUser['role']): role is DepartmentRole {
  return Object.hasOwn(departmentTabs, role);
}

export function canOpenTab(tab: string, role: AuthUser['role']) {
  if (isDepartmentRole(role)) return departmentTabs[role].includes(tab);
  if (tab === 'appraisals') return role !== 'contractor';
  if (tab === 'inventory' && role === 'sales_consultant') return true;
  if (salesTabs.includes(tab)) return true;
  if (role === 'sales_consultant' || role === 'contractor') return false;
  return managementTabs.includes(tab) || (tab === 'feed-logs' && role === 'super_admin');
}
