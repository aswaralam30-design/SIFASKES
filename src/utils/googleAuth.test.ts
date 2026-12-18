import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getGoogleAccessToken,
  GOOGLE_WORKSPACE_SCOPES,
  isGoogleSheetsAvailable,
  isGoogleSheetsConfigured,
  resolveGoogleSheetsConfigured,
  signOutGoogleForSheets,
} from './googleAuth';

test('resolveGoogleSheetsConfigured honors explicit opt-out and Firebase config presence', () => {
  const validFirebase = {
    apiKey: 'AIzaTestKey123',
    projectId: 'test-project',
    appId: '1:123:web:abc',
  };

  assert.equal(
    resolveGoogleSheetsConfigured({ envFlag: undefined, firebaseOptions: validFirebase }),
    true
  );
  assert.equal(
    resolveGoogleSheetsConfigured({ envFlag: 'true', firebaseOptions: validFirebase }),
    true
  );
  assert.equal(
    resolveGoogleSheetsConfigured({ envFlag: 'false', firebaseOptions: validFirebase }),
    false
  );
  assert.equal(
    resolveGoogleSheetsConfigured({ envFlag: '0', firebaseOptions: validFirebase }),
    false
  );
  assert.equal(
    resolveGoogleSheetsConfigured({ envFlag: undefined, firebaseOptions: {} }),
    false
  );
  assert.equal(
    resolveGoogleSheetsConfigured({
      envFlag: 'true',
      firebaseOptions: {},
      legacyClientId: '12345.apps.googleusercontent.com',
    }),
    true
  );
});

test('isGoogleSheetsConfigured and isGoogleSheetsAvailable activate Google Sheets when online', () => {
  assert.equal(isGoogleSheetsConfigured(), true);
  assert.equal(isGoogleSheetsAvailable(false), true);
  assert.equal(isGoogleSheetsAvailable(true), false);
});

test('GOOGLE_WORKSPACE_SCOPES includes required Sheets, Drive readonly, and profile scopes', () => {
  assert.ok(GOOGLE_WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/spreadsheets'));
  assert.ok(GOOGLE_WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/drive.readonly'));
  assert.ok(GOOGLE_WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/userinfo.email'));
  assert.ok(GOOGLE_WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/userinfo.profile'));
});

test('signOutGoogleForSheets clears in-memory access token cleanly', async () => {
  await signOutGoogleForSheets();
  assert.equal(getGoogleAccessToken(), null);
});
