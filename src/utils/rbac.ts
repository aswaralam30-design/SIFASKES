import type { UserRole } from '../types';

export const ALLOWED_ROLES: readonly UserRole[] = [
  'super_admin',
  'admin',
  'teknisi',
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  teknisi: 'Teknisi',
};

export type AppPermission =
  | 'manage_users'
  | 'manage_config_backup'
  | 'manage_master_data'
  | 'verify_data'
  | 'manage_facilities'
  | 'create_inspection'
  | 'create_damage'
  | 'manage_schedules'
  | 'execute_maintenance'
  | 'export_reports'
  | 'view_audit_logs';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<AppPermission>> = {
  super_admin: new Set<AppPermission>([
    'manage_users',
    'manage_config_backup',
    'manage_master_data',
    'verify_data',
    'manage_facilities',
    'create_inspection',
    'create_damage',
    'manage_schedules',
    'execute_maintenance',
    'export_reports',
    'view_audit_logs',
  ]),
  admin: new Set<AppPermission>([
    'manage_master_data',
    'verify_data',
    'manage_facilities',
    'create_inspection',
    'create_damage',
    'manage_schedules',
    'execute_maintenance',
    'export_reports',
    'view_audit_logs',
  ]),
  teknisi: new Set<AppPermission>([
    'create_inspection',
    'execute_maintenance',
  ]),
};

export function isValidRole(role: string): role is UserRole {
  return (ALLOWED_ROLES as readonly string[]).includes(role);
}

export function hasPermission(role: UserRole | undefined | null, permission: AppPermission): boolean {
  if (!role || !isValidRole(role)) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}
