import test from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_ROLES, hasPermission, isValidRole } from './rbac';

test('only the three authorized roles are allowed and operator/pimpinan are excluded', () => {
  assert.deepEqual(ALLOWED_ROLES, ['super_admin', 'admin', 'teknisi']);
  assert.equal(isValidRole('super_admin'), true);
  assert.equal(isValidRole('admin'), true);
  assert.equal(isValidRole('operator'), false);
  assert.equal(isValidRole('teknisi'), true);
  assert.equal(isValidRole('pimpinan'), false);
  assert.equal(isValidRole('guest'), false);
});

test('role permissions enforce boundaries accurately', () => {
  assert.equal(hasPermission('super_admin', 'manage_users'), true);
  assert.equal(hasPermission('super_admin', 'manage_config_backup'), true);
  assert.equal(hasPermission('admin', 'manage_users'), false);
  assert.equal(hasPermission('admin', 'verify_data'), true);
  assert.equal(hasPermission('admin', 'manage_facilities'), true);
  assert.equal(hasPermission('teknisi', 'execute_maintenance'), true);
  assert.equal(hasPermission('teknisi', 'manage_master_data'), false);
});
