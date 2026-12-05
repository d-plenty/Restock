import { useEffect, useState, useSyncExternalStore } from 'react';
import { clearSpeedNotes, speedNotes, speedWords } from '../../lib/speedLog';
import { deviceWord, isIos } from '../../lib/platform';
import { shareTextFile } from '../../lib/backup';

import { captureWhile, clearProblems, problems, problemsText } from '../../lib/diagnostics';
import { recordTrolley } from '../../lib/accounts';
import { getHealth } from '../../lib/health';
import { useLive, useSettings } from '../../lib/useLive';
import { chainName, enabledIn, isPressOnlyShop, SECTION_NAMES, SECTIONS, type Section, type StoreChain } from '../../shops';
import { ShopTest } from './ShopTest';
import { adapterFor } from '../../stores';
import { isNative } from '../../stores/http';
import { localDay } from '../../lib/verdict';
import {
  searchTestSize,
  shareLastSearchTest,
  startSearchTest,
  stopSearchTest,
  watchSearchTest,
  type SearchTestState,
} from '../../lib/searchTest';
import { PageHero, Brief, CheckedAgo, ChainDot, Icon, LoadingBar, TopBar, More, ScreenWaiting } from '../components';
import { useNav } from '../nav';
import { planOf } from '../../lib/checkSchedule';
import { getCheckLog, getCheckTrace, missedSlot, missedWords, OUTCOME_WORDS, traceLines, whenWords } from '../../lib/checkLog';
import { syncInfo } from '../../lib/sync';
import { RestockNative } from '../../lib/sql/native';

import { clearQuiet, onQuiet, quietErrors, type QuietError } from '../../lib/quietErrors';
// Settings → Diagnostics: what went wrong lately, shop by shop, and "Send search details" to
// capture exactly what a shop sends back, so its connection can be fixed.

/** 0.9.0: files are named for the day on the phone's own calendar, not UTC's. */
const today = () => localDay(new Date().toISOString());

export function DiagnosticsScreen() {
  const nav = useNav();
  const settings = useSettings();
  const list = useLive(problems, []);
  const health = useLive(getHealth, []);
  const [chain, setChain] = useState<StoreChain>();
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  if (!settings || !list || !health) return <ScreenWaiting title="Diagnostics" />;

  // 0.10.3: every tab's shops, each once (a shop on two tabs shows with the first).
  const seen = new Set<string>();
  const shops = SECTIONS.flatMap((sec) => enabledIn(settings.enabledChains, sec).filter((c) => !isPressOnlyShop(c)).map((c) => ({ c, sec }))).filter(({ c }) => !seen.has(c) && !!seen.add(c));
  const shop = chain ?? shops[0]?.c;

  const copy = async () => {
    const text = problemsText(list, __APP_VERSION__);
    try {
      await navigator.clipboard.writeText(text);
      nav.toast('Copied');
    } catch {
      await shareTextFile(`restock-diagnostics-${today()}.txt`, text, 'text/plain');
    }
  };

  const send = async () => {
    if (!shop || !term.trim()) return;
    setBusy(true);
    try {
      // 0.9.0: always the shop's online store, never your branch, so the file has no store number
      // or branch in it (the shop's answer would carry them).
      const run = await captureWhile(() => adapterFor(shop)!.search(term.trim()));
      const file = {
        app: 'restock',
        kind: 'search-details',
        version: __APP_VERSION__,
        at: new Date().toISOString(),
        shop,
        shopName: chainName(shop),
        term: term.trim(),
        found: run.result?.length ?? 0,
        firstResults: (run.result ?? []).slice(0, 10),
        error: run.error,
        answers: run.captured,
      };
      await shareTextFile(
        `restock-search-${shop}-${today()}.json`,
        JSON.stringify(file, null, 1),
        'application/json',
        'Restock search details',
      );
      nav.toast(run.error ? `Saved. ${chainName(shop)} said: ${run.error}` : `Saved what ${chainName(shop)} sent back (${file.found} results).`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <TopBar title="Diagnostics" />
      <PageHero icon="pack:tools" tone="slate" lead="Diagnostics" sub="What went wrong lately, in plain words. It stays on your phone unless you copy or send it." />

      {isNative() && <BackgroundChecks />}
      {isNative() && <LastCheck />}

      {/* 0.18.2: how quick Restock is on this phone (lib/speedLog.ts) */}
      <SpeedNotes />

      {/* 0.10.3: any shop, picked or not, with a report to send. */}
      <ShopTest />

      <div className="eyebrow">Each shop</div>
      <div className="card flush">
        {shops.map(({ c, sec }) => {
          const h = health[c];
          return (
            <div key={c} className="row">
              <ChainDot chain={c} />
              <span className="grow">
                <span className="title" style={{ fontSize: 15 }}>
                  {chainName(c)} <span className="small">· {SECTION_NAMES[sec]}</span>
                </span>
                <span className="small">
                  {h?.failingSince && h.error ? (
                    <>
                      <Icon name="alert" size={13} /> {h.error}
                    </>
                  ) : h?.lastOk ? (
                    <>
                      Working · <CheckedAgo date={h.lastOk} />
                    </>
                  ) : (
                    'Not used yet'
                  )}
                </span>
              </span>
            </div>
          );
        })}
      </div>

      <div className="eyebrow">Latest problems</div>
      <div className="card flush">
        {list.slice(0, 30).map((p) => (
          <div key={p.at + p.chain + p.message} className="row" style={{ alignItems: 'flex-start' }}>
            <ChainDot chain={p.chain} />
            <span className="grow">
              <span className="small" style={{ fontWeight: 700 }}>
                {chainName(p.chain)} · {p.what} ·{' '}
                {new Date(p.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </span>
              <span className="small">{p.message}</span>
            </span>
          </div>
        ))}
        {!list.length && (
          <p className="small" style={{ padding: 14, margin: 0 }}>
            Nothing has gone wrong lately.
          </p>
        )}
      </div>
      <div className="two">
        <button className="btn" onClick={() => void copy()}>
          <Icon name="share" size={17} /> Copy
        </button>
        <button className="btn" disabled={!list.length} onClick={() => void clearProblems()}>
          <Icon name="trash" size={17} /> Clear
        </button>
      </div>

      <QuietProblems />

      <SearchTest />

      <TrolleyRecorder />

      <div className="eyebrow">Send search details</div>
      <div className="card">
        <p className="small" style={{ margin: 0 }}>Run one search and save what the shop sent back, to send to the developer.{' '}<More title="Capturing a shop's answer"><p>If a shop's search looks wrong, run one search here. Restock searches the shop's website (not your branch) and saves exactly what
          the shop sent back into a file you can send to the developer, so the connection can be fixed. Nothing from your pantry, lists or
          settings goes in it.</p></More></p>
        <p className="small" style={{ margin: 0 }}><Brief title="Send search details">The answer can be about you if you're signed in to that shop. Open the file and check it before you send it.</Brief></p>
        <label className="field">
          <span>Shop</span>
          <select className="input" value={shop ?? ''} onChange={(e) => setChain(e.target.value as StoreChain)}>
            {shops.map(({ c }) => (
              <option key={c} value={c}>
                {chainName(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Search for</span>
          <input className="input" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. paracetamol" />
        </label>
        <button className="btn primary" disabled={!isNative() || busy || !term.trim() || !shop} onClick={() => void send()}>
          {busy ? 'Searching…' : 'Search and save the details'}
        </button>
        {busy && <LoadingBar seconds={15} />}
        {!isNative() && <p className="small">This works in the Android app.</p>}
      </div>
    </div>
  );
}

/**
 * Record adding to a trolley: you add one item on the shop's own website inside Restock, and
 * Restock saves what the website asked its servers (its own API calls only, personal details
 * removed) into a file to send to the developer, so Restock can learn to fill that trolley.
 */
function TrolleyRecorder() {
  const nav = useNav();
  const [chain, setChain] = useState<'coles' | 'woolworths'>('coles');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const run = async () => {
    setBusy(true);
    setNote(undefined);
    try {
      const calls = await recordTrolley(chain);
      if (!calls.length) {
        setNote(`Nothing was recorded. Make sure you added an item to your ${chainName(chain)} trolley before tapping Done.`);
        return;
      }
      const file = { app: 'restock', kind: 'trolley-recording', version: __APP_VERSION__, at: new Date().toISOString(), shop: chain, calls };
      await shareTextFile(
        `restock-trolley-${chain}-${today()}.json`,
        JSON.stringify(file, null, 1),
        'application/json',
        'Restock trolley recording',
      );
      nav.toast(`Saved ${calls.length} steps from ${chainName(chain)}`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="eyebrow">Record adding to a trolley</div>
      <div className="card">
        <p className="small" style={{ margin: 0 }}>Teaches Restock to fill your trolley: record adding one item on the shop's page.{' '}<More title="Recording a trolley"><p>Teaches Restock to fill your trolley. Sign in to the shop first (Settings → My shops). Then tap Record, add any one item to your trolley on
          the shop's page, and tap Done. Restock saves only the shop's own trolley and search calls, with names, emails, addresses and card numbers
          removed, into a file for you to send. You can open it and check before sending.</p></More></p>
        <div className="seg" role="radiogroup" aria-label="Which shop">
          {(['coles', 'woolworths'] as const).map((c) => (
            <button key={c} role="radio" aria-checked={chain === c} className={chain === c ? 'on' : ''} onClick={() => setChain(c)}>
              {chainName(c)}
            </button>
          ))}
        </div>
        <button className="btn primary" disabled={busy || !isNative()} onClick={() => void run()}>
          <Icon name="cartPlus" size={17} />{' '}
          {busy ? 'Recording…' : isNative() ? `Record at ${chainName(chain)}` : 'Recording works in the Android app'}
        </button>
        {note && (
          <div className="banner amber" style={{ fontSize: 13 }}>
            {note}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * The search test (0.8.6): a list of everyday words searched at your shops, marked, and saved to
 * one file for the developer, so search can be made better with what your phone really gets. It
 * keeps going with the screen off, with a notification showing how far it's got.
 */
function SearchTest() {
  const nav = useNav();
  const [which, setWhich] = useState<'all' | Section>('pantry');
  const [every, setEvery] = useState(false);
  const [count, setCount] = useState<number>();
  const [test, setTest] = useState<SearchTestState>({});
  const sections: Section[] = which === 'all' ? SECTIONS : [which];
  useEffect(() => watchSearchTest(setTest), []);
  useEffect(() => {
    void searchTestSize(sections, every).then(setCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [which, every]);
  const progress = test.progress;

  const start = async () => {
    try {
      const how = await startSearchTest(sections, every);
      if (how === 'saved') nav.toast('Search test done. Send it from here.');
    } catch (e) {
      nav.toast(e instanceof Error ? e.message : String(e));
    }
  };

  // About 5 seconds a search on a phone: the shop's answer and a pause before the next one.
  const minutes = Math.max(1, Math.round(((count ?? 0) * 5) / 60));
  return (
    <>
      <div className="eyebrow">Search test</div>
      <div className="card">
        <p className="small" style={{ margin: 0 }}>Searches everyday words at each shop and saves what came back, to send to the developer.{' '}<More title="Search test"><p>Searches a list of everyday words (milk, Western Star, Panadol, VB…) at each of your shops, the way Restock does, and saves what came
          back in one file you can send to the developer, so search can be made better. One search at a time with a pause in between. The file
          has the shops' answers and the test words: nothing from your pantry, lists or settings, and no branch numbers.</p></More></p>
        <label className="field">
          <span>Which shops</span>
          <select className="input" value={which} disabled={!!progress} onChange={(e) => setWhich(e.target.value as 'all' | Section)}>
            <option value="pantry">Supermarkets</option>
            <option value="keg">Bottle shops</option>
            <option value="pharmacy">Chemists</option>
            <option value="baby">Baby shops</option>
            <option value="pets">Pet shops</option>
            <option value="all">All of them</option>
          </select>
        </label>
        <label className="row" style={{ padding: 0 }}>
          <input type="checkbox" className="switch" checked={every} disabled={!!progress} onChange={(e) => setEvery(e.target.checked)} />
          <span className="grow small">Every word (about four times as many)</span>
        </label>
        {progress ? (
          <>
            <p className="small" style={{ margin: 0 }}>
              {progress.done} of {progress.total}: {progress.now}
            </p>
            <div className="loading-bar" role="progressbar" aria-label="Search test" aria-valuenow={progress.done} aria-valuemax={progress.total}>
              <span style={{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }} />
            </div>
            <p className="small" style={{ margin: 0 }}>
              You can lock the phone or use other apps: it keeps going, and the notification shows how far it's got.
            </p>
            <button className="btn" onClick={stopSearchTest}>
              Stop and save what it has
            </button>
          </>
        ) : (
          <button className="btn primary" disabled={!isNative() || !count} onClick={() => void start()}>
            {count ? `Start: ${count} searches, about ${minutes} minute${minutes === 1 ? '' : 's'}` : 'No shops on for this'}
          </button>
        )}
        {!isNative() && <p className="small">This works in the Android app.</p>}
        {test.last && !progress && (
          <>
            <p className="small" style={{ margin: 0 }}>
              Last test: {new Date(test.last.at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}
              {test.last.stoppedEarly ? ' (stopped early)' : ''}
            </p>
            <pre className="small" style={{ whiteSpace: 'pre-wrap', overflowX: 'auto', margin: 0 }}>
              {test.last.summary}
            </pre>
            <button className="btn" onClick={() => void shareLastSearchTest()}>
              Send the last test
            </button>
          </>
        )}
      </div>
    </>
  );
}

/**
 * 0.10.2: the scheduled price checks: the last few, whether each ran and finished, and Restock's
 * battery setting (Android decides when background work runs, and can hold it back).
 */
function BackgroundChecks() {
  const settings = useSettings();
  const runs = useLive(getCheckLog, []) ?? [];
  const info = useLive(syncInfo, []);
  if (!settings) return null;
  const plan = planOf(settings);
  const missed = settings.sync.backgroundActivity ? missedSlot(plan, settings.lastCheck, runs) : undefined;
  const held = !!info?.backgroundRestricted || info?.batteryExempt === false;
  return (
    <>
      <div className="eyebrow" id="d-checks">
        Background checks
      </div>
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {!settings.sync.backgroundActivity ? (
          <p className="small" style={{ margin: 0 }}>
            Background activity is off (Settings → Your data → Household sync), so prices are only checked when you tap Check now.
          </p>
        ) : (
          <>
            <p className="small" style={{ margin: 0 }}>
              Last finished: <strong>{whenWords(settings.lastCheck)}</strong>.
              {missed !== undefined ? ` ${missedWords(missed, runs)}.` : ''}
            </p>
            {runs.length > 0 ? (
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {runs.slice(0, 6).map((r) => (
                  <li key={r.start}>
                    {whenWords(r.slot)} check: {OUTCOME_WORDS[r.outcome]}
                    {r.outcome === 'done' && r.checked !== undefined ? ` (${r.checked} checked${r.errors ? `, ${r.errors} shop${r.errors === 1 ? '' : 's'} with a problem` : ''})` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small" style={{ margin: 0 }}>
                No scheduled checks noted yet (they're noted from 0.10.2).
              </p>
            )}
            {/* 0.18.3: on iPhone and iPad it isn't Android: the check runs when Restock opens (iOS only lets it run in the background now and then). */}
            {isIos() ? (
              <p className="small" style={{ margin: 0 }}>
                A check that never started was waiting for Restock to be opened.{' '}
                <More title="Why a check didn't run">
                  <p>
                    On {deviceWord() === 'iPad' ? 'an iPad' : 'an iPhone'}, the day's check runs when Restock is opened after the set time. iOS only lets it run in the background now and then, when it chooses. One that stopped part way was closed, or
                    lost its connection, before it finished; it carries on next time.
                  </p>
                </More>
              </p>
            ) : (
              <p className="small" style={{ margin: 0 }}>A check that never started was held back by Android.{' '}<More title="Why a check didn't run"><p>A check that never started was held back by Android, or was waiting for a connection or more battery (it needs both). One that
              stopped part way ran out of the time Android gives it.</p></More></p>
            )}
          </>
        )}
        {/* 0.18.3: Android's battery setting; iPhones and iPads have none like it. */}
        {!isIos() && <p className="small" style={{ margin: 0, fontWeight: 600, color: held ? 'var(--amber-ink)' : 'var(--green-ink)' }}>
          {info?.backgroundRestricted
            ? "Restock's battery setting is Restricted, so Android holds its checks back."
            : info?.batteryExempt === false
              ? "Restock's battery setting is Optimised, so Android can delay its checks."
              : "Restock's battery setting is Unrestricted: checks run on time."}
        </p>}
        {held && !isIos() && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn small primary" onClick={() => void RestockNative.requestBatteryExemption().catch(() => undefined)}>
              Let it run in the background
            </button>
            <button className="btn small" onClick={() => void RestockNative.openAppSettings().catch(() => undefined)}>
              Open Restock's settings
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * 0.15.0: errors background work caught and carried on from (lib/quietErrors.ts): a sync round, a
 * price check, saving the database. Shown so one that keeps coming back can be seen and sent.
 */
function QuietProblems() {
  const nav = useNav();
  const list = useSyncExternalStore(onQuiet, quietErrorsSnapshot);
  const text = () => list.map((e) => `${e.at}  ${e.where}: ${e.message}`).join('\n');
  return (
    <>
      <div className="eyebrow">Quiet problems</div>
      <div className="card flush">
        {list.slice(0, 20).map((e) => (
          <div key={e.at + e.where + e.message} className="row" style={{ alignItems: 'flex-start' }}>
            <span className="grow">
              <span className="small" style={{ fontWeight: 700 }}>
                {e.where} · {new Date(e.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </span>
              <span className="small">{e.message}</span>
            </span>
          </div>
        ))}
        {!list.length && (
          <p className="small" style={{ padding: 14, margin: 0 }}>
            Nothing has gone wrong in the background.
          </p>
        )}
      </div>
      {!!list.length && (
        <div className="two">
          <button
            className="btn"
            onClick={() =>
              void navigator.clipboard.writeText(text()).then(
                () => nav.toast('Copied'),
                () => shareTextFile(`restock-quiet-problems-${today()}.txt`, text(), 'text/plain'),
              )
            }
          >
            <Icon name="share" size={17} /> Copy
          </button>
          <button className="btn" onClick={() => clearQuiet()}>
            <Icon name="trash" size={17} /> Clear
          </button>
        </div>
      )}
    </>
  );
}

// useSyncExternalStore needs the same array until something changes.
let quietSnap: QuietError[] | undefined;
onQuiet(() => (quietSnap = undefined));
const quietErrorsSnapshot = () => (quietSnap ??= quietErrors());

/**
 * 1.0.3: the last price check, step by step (PriceChecker.java's timeline): what it waited for, the
 * household sync, each shop's products and the slowest, and where it is now or how it ended. Looked
 * at again every few seconds while it's going, so a check that's stuck shows where.
 */
function LastCheck() {
  const nav = useNav();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 4000);
    return () => clearInterval(t);
  }, []);
  const trace = useLive(getCheckTrace, [tick]);
  if (!trace) return null;
  const lines = traceLines(trace, (c) => chainName(c as StoreChain));
  const copy = async () => {
    const text = [`Restock ${__APP_VERSION__}: the last price check`, ...lines].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      nav.toast('Copied');
    } catch {
      await shareTextFile(`restock-last-check-${today()}.txt`, text, 'text/plain');
    }
  };
  return (
    <>
      <div className="eyebrow">The last price check, step by step</div>
      <div className="card" style={{ gap: 8 }}>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <span className="row-btns" style={{ display: 'flex', gap: 8 }}>
          <button className="btn small" onClick={() => void copy()}>
            Copy
          </button>
        </span>
      </div>
    </>
  );
}

/** 0.18.2: Speed on this phone: the slow moments lately, with Copy (for a report). */
function SpeedNotes() {
  const nav = useNav();
  const [notes, setNotes] = useState(speedNotes);
  const copy = async () => {
    const text = [`Restock ${__APP_VERSION__} speed notes`, ...notes.map((n) => `${new Date(n.at).toLocaleString('en-AU')}  ${speedWords(n)}`)].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      nav.toast('Copied');
    } catch {
      await shareTextFile(`restock-speed-${today()}.txt`, text, 'text/plain');
    }
  };
  return (
    <>
      <div className="eyebrow">Speed on this {deviceWord()}</div>
      <div className="card" style={{ gap: 8 }}>
        {notes.length === 0 ? (
          <span className="small">Nothing slow lately. Screens that take more than a moment to show, and times it was too busy to answer a tap, are listed here.</span>
        ) : (
          <ul className="small speed-notes">
            {notes.slice(0, 20).map((n) => (
              <li key={`${n.at}-${n.what}-${n.ms}`}>
                <span className="num">{new Date(n.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).toLowerCase()}</span> {speedWords(n)}
              </li>
            ))}
          </ul>
        )}
        <span className="row-btns" style={{ display: 'flex', gap: 8 }}>
          <button className="btn small" disabled={!notes.length} onClick={() => void copy()}>
            Copy
          </button>
          <button
            className="btn small"
            disabled={!notes.length}
            onClick={() => {
              clearSpeedNotes();
              setNotes([]);
            }}
          >
            Clear
          </button>
        </span>
      </div>
    </>
  );
}
