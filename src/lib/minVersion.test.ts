import { describe, expect, it } from 'vitest';
import { appTooOld, MIN_APP, oldAppWords, oldPeerAppWords, oldServerWords, peerTooOld, peerVersionWords, versionParts } from './minVersion';
import { backupTooOld, OLD_BACKUP_WORDS, readBackup } from './backup';

describe('the oldest Restock that still syncs', () => {
  it('is 0.20.0 (0.20.3, ready for 1.0)', () => expect(MIN_APP).toBe('0.20.0'));
  it('calls older versions too old, and the same or newer fine', () => {
    for (const v of ['0.9.4', '0.13.1', '0.14.0', '0.19.0', '0.19.12']) expect(appTooOld(v), v).toBe(true);
    for (const v of ['0.20.0', '0.20.1', '0.20.3', '1.0.0', '0.20.0-debug']) expect(appTooOld(v), v).toBe(false);
  });
  it('never calls an unknown version too old', () => {
    for (const v of [undefined, null, '', 'abc', '1.2']) expect(appTooOld(v)).toBe(false);
    expect(versionParts('0.14.1')).toEqual([0, 14, 1]);
  });
  it('tells the person what to do', () => {
    expect(oldAppWords()).toContain('Update Restock on this phone to 0.20.0 or newer');
    expect(oldServerWords('0.19.0')).toMatch(/Restock server 0\.19\.0\. Update it to 0\.20\.0 or newer first/);
  });
});

describe('0.20.3: phones that sync straight to each other say their version', () => {
  it('Android and the iPhone app go by the same oldest version, and say the same words', async () => {
    const { readFileSync } = await import('node:fs');
    const java = readFileSync(new URL('../../android/app/src/main/java/org/plentysoftware/restock/SyncEngine.java', import.meta.url), 'utf8');
    expect(/static final String MIN_APP = "([^"]+)";/.exec(java)?.[1]).toBe(MIN_APP);
    expect(java).toContain('"Update Restock on this phone to " + MIN_APP + " or newer to keep syncing. Older versions can\'t sync with this one."');
    expect(oldAppWords()).toBe("Update Restock on this phone to 0.20.0 or newer to keep syncing. Older versions can't sync with this one.");
    // both put "app" in the hello and in a phone's own file
    for (const f of ['SyncEngine.java', 'SyncFolder.java']) expect(readFileSync(new URL(`../../android/app/src/main/java/org/plentysoftware/restock/${f}`, import.meta.url), 'utf8')).toMatch(/put\("app", PhoneSummary\.appVersion\)/);
  });
});

describe('0.20.3: backup files follow the same rule', () => {
  const file = (o: object) => JSON.stringify({ app: 'restock', version: 2, tables: {}, ...o });
  it('a file that says which Restock made it goes by that', () => {
    expect(backupTooOld({ madeWith: '0.19.0', exportedAt: '2027-01-01T00:00:00Z' })).toBe(true);
    expect(backupTooOld({ madeWith: '0.20.3', exportedAt: '2020-01-01T00:00:00Z' })).toBe(false);
    expect(backupTooOld({ madeWith: '1.0.0' })).toBe(false);
  });
  it('one that doesn’t (0.20.0 to 0.20.2, and everything older) goes by its date: before 0.20.0 came out is too old', () => {
    expect(backupTooOld({ exportedAt: '2026-11-27T23:59:59Z' })).toBe(true);
    expect(backupTooOld({ exportedAt: '2026-10-01T00:00:00Z' })).toBe(true);
    expect(backupTooOld({ exportedAt: '2026-11-29T02:00:00Z' })).toBe(false);
    expect(backupTooOld({ exportedAt: '' })).toBe(false);
    expect(backupTooOld({})).toBe(false);
  });
  it('an old file is refused with words that say what to do; a new one opens', () => {
    expect(() => readBackup(file({ exportedAt: '2026-10-01T00:00:00Z' }))).toThrow(OLD_BACKUP_WORDS);
    expect(OLD_BACKUP_WORDS).toMatch(/older than 0\.20\.0.*Make a new one/);
    expect(readBackup(file({ exportedAt: '2026-11-30T00:00:00Z', madeWith: '0.20.3' })).counts.items).toBe(0);
  });
});

describe('1.0.0: phone to phone, a phone that doesn’t say its version is too old', () => {
  it('0.20.2 and older say nothing: turned away, and told to get 0.20.3', () => {
    for (const v of [undefined, null, '', 'abc', '0.19.0']) expect(peerTooOld(v), String(v)).toBe(true);
    for (const v of ['0.20.0', '0.20.3', '1.0.0']) expect(peerTooOld(v), v).toBe(false);
    expect(oldPeerAppWords(undefined)).toContain('0.20.3 or newer');
    expect(oldPeerAppWords('0.19.0')).toContain(`${MIN_APP} or newer`);
    expect(peerVersionWords(undefined)).toBe('0.20.2 or older');
    expect(peerVersionWords('0.19.0')).toBe('0.19.0');
  });
});
