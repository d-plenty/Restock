import { useState } from 'react';
import { AUTO_GIFT_NOTE, BACKUP_EVERY, BACKUP_KEEP, everyLabel, defaultBackupFolder, maybeAutoBackup } from '../../lib/autoBackup';
import { BACKUP_REMIND, remindDays, remindLabel } from '../../lib/backup';
import { askPassword, confirmAction } from '../../lib/confirm';
import { getSettings, priceHistorySpan, updateSettings } from '../../lib/db';
// 0.9.5 (save): Settings → Automatic backups waits for Save settings (settingsDraft.ts).
import * as draft from '../../lib/settingsDraft';
import { useLive } from '../../lib/useLive';
import { RestockNative } from '../../lib/sql/native';
import { isNative } from '../../stores/http';
import { isIos } from '../../lib/platform';
import type { Settings } from '../../types';
import { Brief, Icon, More, timeAgo } from '../components';
import { pricesIn } from './BackupParts';
import { LOCAL_SUGGESTED } from '../../lib/protection';
import { useNav } from '../nav';

/**
 * Automatic backups (off unless switched on): a whole backup saved into a folder the person
 * picks, when Restock is opened and the last one is older than they chose. The oldest automatic
 * backups are removed so only the newest few are kept.
 */
export function AutoBackupSettings({ settings, inSetup }: { settings: Settings; inSetup?: boolean }) {
  const nav = useNav();
  const b = settings.autoBackup;
  const [busy, setBusy] = useState(false);
  // 0.9.1: say how much price history goes in.
  const span = useLive(priceHistorySpan, []);
  const set = async (patch: Partial<Settings['autoBackup']>) => {
    const latest = await draft.getSettings();
    return draft.updateSettings({ autoBackup: { ...latest.autoBackup, ...patch } });
  };

  const pick = async (): Promise<boolean> => {
    if (!isNative()) {
      nav.toast('Picking a folder works in the Android app.');
      return false;
    }
    try {
      const f = await RestockNative.pickFolder();
      await set({ folder: f.uri, folderName: f.name, lastError: undefined });
      return true;
    } catch {
      return false;
    }
  };

  const toggle = async (on: boolean) => {
    // 0.9.11: no folder yet? Documents/Restock backups, made for you. "Change folder" picks another.
    if (on && !b.folder) {
      const d = await defaultBackupFolder();
      if (d) await set({ folder: d.uri, folderName: d.name, lastError: undefined });
      else if (!(await pick())) return;
    }
    await set({ enabled: on });
    // 0.9.5 (save): the first one once it's saved.
    await draft.afterSave('first-backup', async (s) => {
      if (!s.autoBackup.enabled) return;
      const name = await maybeAutoBackup().catch(() => undefined);
      if (name) nav.toast(`First backup saved: ${name}`);
    });
  };

  // 0.9.0: lock automatic backups with a password.
  const setPassword = async () => {
    const pw = await askPassword(b.password ? 'New password for automatic backups' : 'Password for automatic backups', {
      detail: 'Use one you won’t forget: without it, these backups can’t be opened by anyone, including you. At least 8 characters.',
      action: 'Next',
    });
    if (!pw) return;
    if (pw.length < 8) return nav.toast('Use at least 8 characters.');
    const again = await askPassword('Type it again', { action: 'Lock automatic backups' });
    if (again === undefined) return;
    if (again !== pw) return nav.toast('Those didn’t match. Nothing changed.');
    await set({ password: pw });
    nav.toast(draft.draftOpen() ? 'Save settings to lock automatic backups with your password' : 'Automatic backups will be locked with your password');
  };
  const removePassword = async () => {
    const ok = await confirmAction('Stop locking automatic backups?', {
      detail: 'New automatic backups won’t need a password. The ones already saved still do.',
      action: 'Stop locking',
    });
    if (ok) await set({ password: undefined });
  };

  const now = async () => {
    // 0.9.5 (save): it backs up with the saved settings (the folder, the password).
    if (draft.hasUnsaved()) return nav.toast('Save settings first, then back up now.');
    setBusy(true);
    try {
      const name = await maybeAutoBackup(true);
      nav.toast(name ? `Saved ${name}` : 'Pick a folder first');
    } catch (e) {
      nav.toast(`Backup failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card flush">
      <label className="check">
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span className="title" style={{ fontSize: 15 }}>
            Back up automatically
          </span>
          <span className="small">
            {isIos() ? 'A whole backup on this iPhone, when you open Restock.' : 'A whole backup into a folder on this phone.'}{' '}
            <More title="Back up automatically">
              <p>
                {isIos()
                  ? 'Restock saves a whole backup on this iPhone when you open it and the last one is old enough. An iPhone can’t do it while Restock is closed.'
                  : 'Restock saves a whole backup into Documents/Restock backups on this phone, or a folder you pick (Nextcloud or Syncthing, say).'}
              </p>
              <p>
                {pricesIn(settings, span)} {AUTO_GIFT_NOTE}
              </p>
            </More>
          </span>
        </span>
        <input type="checkbox" className="switch" checked={b.enabled} onChange={(e) => void toggle(e.target.checked)} aria-label="Back up automatically" />
      </label>
      {isIos() ? (
        // 0.13.2: an iPhone keeps them in one place (the Files app shows it), so there's nothing to pick.
        <div className="row">
          <span className="grow">
            <span className="title" style={{ fontSize: 15 }}>
              Where they go
            </span>
            <span className="small">
              <Brief title="Where they go">The Files app → On My iPhone → Restock → Restock backups. From there you can copy one to iCloud Drive or send it to another phone.</Brief>
            </span>
          </span>
        </div>
      ) : (
        <button className="row" onClick={() => void pick()}>
          <span className="grow">
            <span className="title" style={{ fontSize: 15 }}>
              Folder
            </span>
            <span className="small">{b.folderName ?? 'Documents/Restock backups, made for you when you turn this on'}</span>
          </span>
          <span className="small" style={{ fontWeight: 700 }}>
            {b.folder ? 'Change' : 'Pick'}
          </span>
        </button>
      )}
      <label className="check">
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span className="title" style={{ fontSize: 15 }}>
            How often
          </span>
          <span className="small">When the last one is older than this.</span>
        </span>
        <select
          className="input"
          style={{ width: 'auto' }}
          value={b.everyDays}
          aria-label="How often to back up"
          onChange={(e) => void set({ everyDays: parseInt(e.target.value, 10) })}
        >
          {BACKUP_EVERY.map((d) => (
            <option key={d} value={d}>
              {everyLabel(d)}
              {d === 7 ? ' (default)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span className="title" style={{ fontSize: 15 }}>
            Keep the newest
          </span>
          <span className="small">Older ones are removed. Your other files are never touched.</span>
        </span>
        <select
          className="input"
          style={{ width: 'auto' }}
          value={b.keep}
          aria-label="How many automatic backups to keep"
          onChange={(e) => void set({ keep: parseInt(e.target.value, 10) })}
        >
          {BACKUP_KEEP.map((k) => (
            <option key={k} value={k}>
              {k} backups{k === 5 ? ' (default)' : ''}
            </option>
          ))}
        </select>
      </label>
      {settings.receipts.enabled && (
        <label className="check">
          <input type="checkbox" className="switch" checked={b.receiptPhotos !== false} onChange={(e) => void set({ receiptPhotos: e.target.checked })} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Include receipt photos
            </span>
            <span className="small">Restock&rsquo;s photos of your receipts. Untick for smaller backups.</span>
          </span>
        </label>
      )}
      <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <span className="grow">
          <span className="title" style={{ fontSize: 15 }}>
            Lock with a password
          </span>
          <span className="small">
            {b.password
              ? 'On. Restoring asks for it. Kept on this phone only.'
              : 'Off. Worth it if the folder is in the cloud (backups hold card numbers).'}
          </span>
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn small" onClick={() => void setPassword()}>
            {b.password ? 'Change' : 'Set a password'}
          </button>
          {b.password && (
            <button className="btn small" onClick={() => void removePassword()}>
              Remove
            </button>
          )}
        </span>
      </div>
      {!inSetup && (
        // 0.12.8: how often Home reminds you to back up (it was fixed at once a month)
        <label className="check">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Remind me to back up
            </span>
            <span className="small">On Home, when nothing keeps a copy of your pantry.</span>
          </span>
          <select
            className="input"
            style={{ width: 'auto' }}
            value={remindDays(settings)}
            aria-label="How often to remind me to back up"
            onChange={(e) => void draft.updateSettings({ backupRemindDays: parseInt(e.target.value, 10) })}
          >
            {BACKUP_REMIND.map((d) => (
              <option key={d} value={d}>
                {remindLabel(d)}
                {d === 30 ? ' (default)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {!inSetup && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <span className="grow" style={{ minWidth: 180 }}>
            <span className="small">{b.lastAt ? `Last backup ${timeAgo(b.lastAt)}` : 'No automatic backup yet'}</span>
            {b.lastError && (
              <span className="small" style={{ color: 'var(--red-ink)' }}>
                <Icon name="alert" size={13} /> Last try failed: {b.lastError}
              </span>
            )}
          </span>
          <button className="btn small" disabled={!b.folder || busy} onClick={() => void now()}>
            {busy ? 'Saving…' : 'Back up now'}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 0.9.3: with only phone-to-phone sync or a Restock server keeping a copy, suggest a backup on
 * this phone as well: weekly, keeping the newest 4. One tap picks the folder and turns it on.
 */
export function SuggestLocalBackup({ text }: { text: string }) {
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const turnOn = async () => {
    if (!isNative()) return nav.toast('Picking a folder works in the Android app.');
    setBusy(true);
    try {
      let f: { uri: string; name: string } | undefined = await defaultBackupFolder();
      if (!f)
        try {
          f = await RestockNative.pickFolder();
        } catch {
          return;
        }
      const latest = await getSettings();
      await updateSettings({
        autoBackup: { ...latest.autoBackup, folder: f.uri, folderName: f.name, lastError: undefined, enabled: true, ...LOCAL_SUGGESTED },
      });
      const name = await maybeAutoBackup().catch(() => undefined);
      nav.toast(name ? `Backing up weekly, keeping 4. First one saved: ${name}` : 'Backing up weekly, keeping the newest 4');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="banner amber" role="note" style={{ gap: 8 }}>
      <strong>Also keep a backup on this phone</strong>
      <span style={{ fontSize: 13 }}>{text}</span>
      <button className="btn small" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void turnOn()}>
        {busy ? 'Setting it up…' : 'Back up weekly, keep 4'}
      </button>
    </div>
  );
}
