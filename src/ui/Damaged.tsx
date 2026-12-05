// 0.20.0: the screen for a damaged database (lib/damaged.ts says how it's noticed). It takes the
// place of the whole app: nothing else can be trusted to load. Repair where the app can (the iPhone
// and iPad app: ios/nativeDb.ts), or erase and start again; the details can be copied for a report.
import { useEffect, useState } from 'react';
import { clearDamage, damageNow, onDamage } from '../lib/damaged';
import { eraseEverything } from '../lib/db';
import { isIos } from '../lib/platform';
import type { RepairReport } from '../lib/repair';

/** The damage, live (undefined when the database is fine). */
export function useDamage(): { why: string; at: number } | undefined {
  const [d, setD] = useState(damageNow);
  useEffect(() => onDamage(() => setD(damageNow())), []);
  return d;
}

export function mendedWords(r: RepairReport): string {
  const rows = r.rows.toLocaleString('en-AU');
  if (!r.lost.length) return `Mended. Everything could be read: ${rows} records were copied to a fresh database.`;
  return `Mended. ${rows} records were copied to a fresh database. Some of these couldn’t be read and may be missing a part: ${r.lost.join(', ')}.`;
}

export function DamagedScreen({ why }: { why: string }) {
  const [canRepair, setCanRepair] = useState<boolean | undefined>(() => (isIos() ? undefined : false));
  const [doing, setDoing] = useState<string>();
  const [done, setDone] = useState<string>();
  const [error, setError] = useState<string>();
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!isIos()) return;
    void import('../ios/nativeDb').then((m) => m.canRepairHere()).then(setCanRepair, () => setCanRepair(false));
  }, []);
  const details = `Restock ${__APP_VERSION__} · the database is damaged\n${why}${error ? `\nRepair: ${error}` : ''}`;
  const repair = async () => {
    setError(undefined);
    setDoing('Starting');
    try {
      const { repairAppleDatabase } = await import('../ios/nativeDb');
      const r = await repairAppleDatabase(setDoing);
      try {
        // Told after it starts again: what was mended, and to sync everything again if it shares a household.
        localStorage.setItem('restock.mended', JSON.stringify({ at: Date.now(), text: mendedWords(r), lost: r.lost }));
      } catch {
        // No storage: the words below are shown now instead.
      }
      setDoing(undefined);
      setDone(mendedWords(r));
    } catch (e) {
      setDoing(undefined);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const erase = async () => {
    setError(undefined);
    setDoing('Erasing');
    try {
      await eraseEverything();
      clearDamage();
      globalThis.location?.reload();
    } catch (e) {
      setDoing(undefined);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setCopied(true);
    } catch {
      // No clipboard: the words are on the screen.
    }
  };
  return (
    <div className="app">
      <div className="screen" role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1>Restock’s database on this {isIos() ? 'iPhone' : 'phone'} is damaged</h1>
        {done ? (
          <>
            <p>{done}</p>
            <p className="small">The damaged file is kept beside the new one until the next repair. If this phone shares a household, open Settings → Your data → Household sync and press Resync afterwards, so anything missing comes back.</p>
            <button className="btn primary block" onClick={() => globalThis.location?.reload()}>
              Open Restock
            </button>
          </>
        ) : (
          <>
            <p>The file that holds your items and prices can’t be read properly, so Restock can’t show them. This isn’t something you did.</p>
            {canRepair && (
              <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <strong>Repair it</strong>
                <span className="small">Restock makes a fresh database and copies across everything that can still be read: your items, lists, prices, settings and sync. Often nothing is lost. It takes up to a minute.</span>
                <button className="btn primary block" disabled={!!doing} onClick={() => void repair()}>
                  {doing ? `${doing}…` : 'Repair now'}
                </button>
              </div>
            )}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong>{canRepair ? 'Or erase everything and start fresh' : 'Erase everything and start fresh'}</strong>
              <span className="small">Deletes everything on this phone. If it shares a household, join again afterwards and it all comes back from the others; otherwise import a backup.</span>
              {sure ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn danger" style={{ minHeight: 44 }} disabled={!!doing} onClick={() => void erase()}>
                    Yes, erase everything
                  </button>
                  <button className="btn" style={{ minHeight: 44 }} disabled={!!doing} onClick={() => setSure(false)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button className="btn block" disabled={!!doing} onClick={() => setSure(true)}>
                  Erase everything…
                </button>
              )}
            </div>
            {error && (
              <p className="small" role="status" style={{ color: 'var(--danger, #b3261e)' }}>
                That didn’t work: {error}
              </p>
            )}
            <pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0, userSelect: 'text' }}>
              {details}
            </pre>
            <button className="btn small" style={{ minHeight: 44, alignSelf: 'flex-start' }} onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy details'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
