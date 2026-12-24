export type RoleName = 'SUPER_ADMIN' | 'IT_ADMIN' | 'HR' | 'VIEWER';

const ALL: RoleName[] = ['SUPER_ADMIN', 'IT_ADMIN', 'HR', 'VIEWER'];
const ADMINS: RoleName[] = ['SUPER_ADMIN', 'IT_ADMIN'];

// One place that decides who can do what. Routes only reference these keys.
export const PERMISSIONS = {
  'dashboard:read': ALL,
  'employees:read': ALL,
  'employees:write': ADMINS,
  'employees:qr': ['SUPER_ADMIN', 'IT_ADMIN', 'HR'] as RoleName[],
  'assets:read': ALL,
  'assets:write': ADMINS,
  'assignments:read': ALL,
  'assignments:write': ADMINS,
  'returns:write': ADMINS,
  'stock:read': ALL,
  'history:read': ALL,
  'maintenance:read': ALL,
  'maintenance:write': ADMINS,
  'clearance:read': ['SUPER_ADMIN', 'IT_ADMIN', 'HR'] as RoleName[],
  'clearance:initiate': ['SUPER_ADMIN', 'HR'] as RoleName[],
  'clearance:exception': ADMINS,
  'reports:read': ALL,
  'users:manage': ['SUPER_ADMIN'] as RoleName[],
  'settings:manage': ['SUPER_ADMIN'] as RoleName[],
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const can = (role: RoleName, perm: Permission) => (PERMISSIONS[perm] as readonly RoleName[]).includes(role);
export const permissionsFor = (role: RoleName) =>
  (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
