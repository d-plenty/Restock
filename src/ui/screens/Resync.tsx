// 0.20.0: Resync (Settings → Your data → Household sync → Resync). What this phone shares with the household, changed in
// one place, then everything compared again (lib/resync.ts). Starting to share something is never a
// merge: the household's copy (the default) or this phone's. Stopping asks whether this phone's copy
// goes (the default) or stays. The same screen on a Restock server and between phones.
import { setWaitSharing } from '../../lib/waitForSpecial';
import { useEffect, useState } from 'react';
import { saveCopyInApp } from '../../lib/backup';
import { askChoice, confirmAction } from '../../lib/confirm';
import { GIFT_SHARE_ABOUT, startSharingGiftCards, stopSharingGiftCards } from '../../lib/giftShare';
import { useLive } from '../../lib/useLive';
import { getSettings, updateSettings } from '../../lib/db';
import { resyncWords, runResync, type ResyncPlan, type Use } from '../../lib/resync';
import { RestockNative, type SyncInfo, type TakeBack } from '../../lib/sql/native';
import { SECTION_NAMES, SECTIONS, type Section } from '../../shops';
import { Brief, More, PageHero, ScreenWaiting, TopBar } from '../components';
import { useNav } from '../nav';

type Kind = 'keg' | 'pharmacy' | 'receipts' | 'cards';

const onServer = (i: SyncInfo) => !!(i.house || i.serverApi === 3);

/** What this phone shares now. */
function sharedNow(i: SyncInfo): Record<Kind, boolean> {
  const tabs = (onServer(i) ? i.myTabs : (i.tabs ?? i.myTabs)) ?? ['pantry'];
  return { keg: tabs.includes('keg'), pharmacy: tabs.includes('pharmacy'), receipts: !!i.shareReceipts, cards: !!i.shareCards };
}

const THING: Record<Kind, string> = { keg: 'Bottle shop', pharmacy: 'Chemist', receipts: 'receipts', cards: 'loyalty cards' };

export function ResyncScreen() {
  const nav = useNav();
  const [info, setInfo] = useState<SyncInfo>();
  const [want, setWant] = useState<Record<Kind, boolean>>();
  const [use, setUse] = useState<Partial<Record<Kind, Use>>>({});
  const [wipe, setWipe] = useState<Partial<Record<Kind, boolean>>>({});
  const [doing, setDoing] = useState<string>();
  const [done, setDone] = useState<string>();
  const [error, setError] = useState<string>();
  // 0.20.2: gift cards have a switch of their own (lib/giftShare.ts): off unless turned on, and only with loyalty cards shared.
  const giftOn = !!useLive(getSettings, [])?.shareGiftCards;
  const [giftSaid, setGiftSaid] = useState<string>();
  // 0.20.3: "Add when it's on special" is shared unless turned off (lib/waitForSpecial.ts); saved straight away.
  const waitOn = useLive(getSettings, [])?.shareWaiting !== false;
  const setGift = async (on: boolean) => {
    setGiftSaid(undefined);
    try {
      if (on) {
        const ok = await confirmAction('Share your gift cards with the household?', {
          detail:
            'Everyone in your household will see each gift card with its number, PIN and balance, and can spend it. Your gift cards are added to the household’s; nobody’s are replaced. Deleting a shared gift card deletes it for everyone. Every phone needs Restock 0.20.2 or newer: on an older version a shared gift card shows up as an odd loyalty card.',
          action: 'Share gift cards',
          danger: false,
        });
        if (!ok) return;
        const r = await startSharingGiftCards();
        void RestockNative.syncNow().catch(() => undefined);
        setGiftSaid(`Gift cards are shared now. ${r.sent} of yours went to the household${r.taken ? `, and ${r.taken} of theirs came here` : ''}. The rest arrive as the phones sync.`);
      } else {
        const pick = await askChoice('Stop sharing gift cards?', 'This is about this phone only. The household keeps the gift cards that were shared, yours among them. Gift cards you added on this phone stay on it either way.', [
          { id: 'remove', label: 'Delete the others’ from this phone', kind: 'primary' },
          { id: 'keep', label: 'Keep what’s here' },
        ]);
        if (!pick) return;
        const n = await stopSharingGiftCards(pick === 'remove');
        setGiftSaid(pick === 'remove' ? `Gift card sharing is off. ${n} of the household’s gift cards left this phone.` : 'Gift card sharing is off. The gift cards here stay, and stop syncing.');
      }
    } catch (e) {
      setGiftSaid(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    void RestockNative.syncInfo().then((i) => {
      setInfo(i);
      setWant(sharedNow(i));
    });
  }, []);
  if (!info || !want) return <ScreenWaiting title="Resync" />;
  if (!info.paired) {
    return (
      <div className="screen">
        <TopBar title="Resync" />
        <p>This phone isn’t in a household yet, so there’s nothing to compare with. Join one, or start one, in Sync.</p>
      </div>
    );
  }
  const server = onServer(info);
  const withWhat = server ? 'your server' : 'the other phones';
  const now = sharedNow(info);
  const rows: { kind: Kind; title: string; sub: string }[] = [
    { kind: 'keg', title: SECTION_NAMES.keg, sub: 'Its items and list · An extra' },
    { kind: 'pharmacy', title: SECTION_NAMES.pharmacy, sub: 'Its items and list · An extra' },
    // Between phones, receipts are the household owner's one switch (Sync → Household), not each phone's.
    ...(server ? [{ kind: 'receipts' as Kind, title: 'Receipts', sub: 'What you spent, and the photos' }] : []),
    { kind: 'cards', title: 'Loyalty cards', sub: 'Flybuys, Everyday Rewards and the like, so anyone can scan them. Gift cards have their own switch, below.' },
  ];
  const turningOn = rows.filter((r) => want[r.kind] && !now[r.kind]).map((r) => r.kind);
  const turningOff = rows.filter((r) => !want[r.kind] && now[r.kind]).map((r) => r.kind);

  const go = async () => {
    setError(undefined);
    setDone(undefined);
    const plan: ResyncPlan = {
      on: turningOn.map((kind) => ({ kind, use: use[kind] ?? 'theirs' })),
      off: turningOff.map((kind) => ({ kind, wipe: wipe[kind] ?? true })),
    };
    const mine = plan.on.filter((x) => x.use === 'mine').map((x) => THING[x.kind as Kind]);
    if (
      mine.length &&
      !(await confirmAction(`Replace the household’s ${mine.join(' and ')} with this phone’s?`, {
        detail: `Everyone in the household gets this phone’s ${mine.join(' and ')}. What the household has now that this phone doesn’t is deleted for everyone. This can’t be undone.`,
        action: 'Replace for everyone',
        danger: true,
      }))
    )
      return;
    setDoing('Starting');
    try {
      // Something on this phone is about to be removed: a copy is kept first (Backups can bring it back).
      if (plan.on.some((x) => x.use === 'theirs') || plan.off.some((x) => x.wipe)) await saveCopyInApp('backups/before-resync.json').catch(() => undefined);
      const r = await runResync(plan, {
        said: setDoing,
        share: async () => {
          const tabs = SECTIONS.filter((t) => t === 'pantry' || (t === 'keg' ? want.keg : t === 'pharmacy' ? want.pharmacy : ((onServer(info) ? info.myTabs : (info.tabs ?? info.myTabs)) ?? []).includes(t)));
          if (server) {
            const stay = (info.takeBack ?? []).filter((t: TakeBack) => (t === 'receipts' ? !want.receipts : t === 'cards' ? !want.cards : !tabs.includes(t as Section)));
            await RestockNative.syncSetServer({ tabs, receipts: want.receipts, cards: want.cards, takeBack: stay });
          } else {
            await RestockNative.syncSet({ tabs, shareCards: want.cards });
          }
          // A tab that's shared now shows on this phone too.
          const s = await getSettings();
          const turnOn = (['keg', 'pharmacy'] as const).filter((t) => want[t] && !s.sections[t]);
          if (turnOn.length) await updateSettings({ sections: { ...s.sections, ...Object.fromEntries(turnOn.map((t) => [t, true])) } });
        },
        sync: async () => {
          const s = await RestockNative.syncNow();
          return { received: s.received, sent: s.sent, reached: s.reached };
        },
      });
      const next = await RestockNative.syncInfo();
      setInfo(next);
      setWant(sharedNow(next));
      setUse({});
      setWipe({});
      setDone(resyncWords(r, withWhat));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDoing(undefined);
    }
  };

  const pick = (name: string, value: string, on: boolean, set: () => void, title: string, sub: string) => (
    <label className="check">
      <input type="radio" name={name} value={value} checked={on} onChange={set} />
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <span className="title" style={{ fontSize: 15 }}>
          {title}
        </span>
        <span className="small">{sub}</span>
      </span>
    </label>
  );

  return (
    <div className="screen">
      <TopBar title="Resync" />
      <PageHero icon="refresh" tone="green" lead="Resync" sub="Pick what this phone shares, then compare everything again, both ways.">
        <span className="small">
          For when phones seem out of step.{' '}
          <More title="Resync">
            <p>
              Check what this phone shares with {withWhat}, then Restock compares everything again, both ways. Use it when phones seem out of step, or to start or stop sharing something.
              {!server && ' On the other phones, open Resync too if they should share the same things.'}
            </p>
          </More>
        </span>
      </PageHero>

      <div className="eyebrow">This phone shares</div>
      <div className="card flush">
        <label className="check" aria-disabled="true">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Groceries
            </span>
            <span className="small">Pantry and shopping list, with prices. Every phone in a household shares these.</span>
          </span>
          <input type="checkbox" className="switch" checked disabled aria-label="Groceries are always shared" />
        </label>
        {rows.map((r) => (
          <label key={r.kind} className="check">
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <span className="title" style={{ fontSize: 15 }}>
                {r.title}
              </span>
              <span className="small">{r.sub}</span>
            </span>
            <input type="checkbox" className="switch" checked={want[r.kind]} disabled={!!doing} aria-label={`Share ${THING[r.kind]}`} onChange={(e) => setWant({ ...want, [r.kind]: e.target.checked })} />
          </label>
        ))}
      </div>

      {/* 0.20.2: gift cards: their own switch, saved straight away (they're added to the household's, never replaced) */}
      <div className="card flush">
        <label className="check" aria-disabled={!now.cards && !giftOn ? 'true' : undefined}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Gift cards
            </span>
            <span className="small">{now.cards || giftOn ? GIFT_SHARE_ABOUT : 'Gift cards travel with loyalty cards: share those first (above, then Save and resync). Until then they stay on this phone.'}</span>
          </span>
          <input type="checkbox" className="switch" checked={giftOn && now.cards} disabled={!!doing || (!now.cards && !giftOn)} aria-label="Share gift cards" onChange={(e) => void setGift(e.target.checked)} />
        </label>
        {giftOn && !now.cards && (
          <p className="small" style={{ margin: '0 14px 12px' }}>
            Turned on, but waiting: loyalty cards aren’t shared from this phone, so gift cards aren’t either.
          </p>
        )}
        {giftSaid && (
          <p className="small" role="status" style={{ margin: '0 14px 12px' }}>
            {giftSaid}
          </p>
        )}
      </div>

      {/* 0.20.3: what's waiting for a special: shared unless turned off, saved straight away */}
      <div className="card flush">
        <label className="check">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Added for you
            </span>
            <span className="small">
              <Brief title="Added for you">
                What Restock adds to the list by itself: every-week items and what’s waiting for a special. On, anyone in the household can set or stop them, the big shop day is the household’s, and each is added once. Off, this phone keeps a copy of what’s set now and carries on by itself.
              </Brief>
            </span>
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={waitOn}
            disabled={!!doing}
            aria-label="Share what’s added for you"
            onChange={(e) => {
              void setWaitSharing(e.target.checked).then(() => void RestockNative.syncNow().catch(() => undefined));
            }}
          />
        </label>
      </div>

      {turningOn.map((k) => (
        <div key={k} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <strong>Starting to share {THING[k]}</strong>
          <span className="small">The two copies are never mixed together. Pick the one to keep.</span>
          {pick(`use-${k}`, 'theirs', (use[k] ?? 'theirs') === 'theirs', () => setUse({ ...use, [k]: 'theirs' }), 'Use the household’s', `This phone’s own ${THING[k]} are replaced by the household’s. A copy of this phone is kept first, in Backups.`)}
          {pick(`use-${k}`, 'mine', use[k] === 'mine', () => setUse({ ...use, [k]: 'mine' }), 'Keep mine', `The household’s ${THING[k]} are replaced by this phone’s, for everyone.`)}
        </div>
      ))}
      {turningOff.map((k) => (
        <div key={k} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <strong>Stopping sharing {THING[k]}</strong>
          <span className="small">This is about this phone only. The household keeps what it has.</span>
          {pick(`wipe-${k}`, 'delete', wipe[k] ?? true, () => setWipe({ ...wipe, [k]: true }), 'Delete from this phone', `This phone’s ${THING[k]} are removed. A copy of this phone is kept first, in Backups.`)}
          {pick(`wipe-${k}`, 'keep', wipe[k] === false, () => setWipe({ ...wipe, [k]: false }), 'Keep what’s here', `They stay on this phone and stop syncing.`)}
        </div>
      ))}

      <button className="btn primary block" disabled={!!doing} onClick={() => void go()}>
        {doing ? `${doing}…` : turningOn.length || turningOff.length ? 'Save and resync' : 'Resync now'}
      </button>
      {done && (
        <p role="status" className="small">
          {done}
        </p>
      )}
      {error && (
        <p role="alert" className="small" style={{ color: 'var(--danger, #b3261e)' }}>
          That didn’t work: {error}
        </p>
      )}
      <button className="btn block" onClick={() => nav.pop()}>
        Done
      </button>
    </div>
  );
}
