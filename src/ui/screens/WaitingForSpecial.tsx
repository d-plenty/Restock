// 0.20.3: at the bottom of the shopping list, "Added for you": what Restock puts on the list by
// itself. Every week (lib/weekly.ts) and Waiting for a special (lib/waitForSpecial.ts), each with its
// items; a name opens the item's page, Stop takes it out. Nothing shows when there's nothing in either.
import { useState } from 'react';
import { useLive } from '../../lib/useLive';
import type { Recommendation } from '../../lib/verdict';
import { setWaitingForSpecial, waitingForSpecial } from '../../lib/waitForSpecial';
import { addNight, DAY_NAMES, everyWords, setWeekly, shopPlan, weeklyItems } from '../../lib/weekly';
import { Icon } from '../components';
import { useNav } from '../nav';
import { ShopDaySheet } from '../WhereTo';

const count = (n: number) => (n === 1 ? '1 item' : `${n} items`);

export function WaitingForSpecial({ recs }: { recs: Recommendation[] | undefined }) {
  const nav = useNav();
  const waitIds = useLive(waitingForSpecial, []);
  const weekIds = useLive(weeklyItems, []);
  const plan = useLive(shopPlan, []) ?? undefined;
  const [changing, setChanging] = useState(false);
  const byName = (a: Recommendation, b: Recommendation) => a.group.name.localeCompare(b.group.name);
  const waiting = (recs ?? []).filter((r) => waitIds?.has(r.group.id)).sort(byName);
  const weekly = (recs ?? []).filter((r) => weekIds?.has(r.group.id)).sort(byName);
  if (!waiting.length && !weekly.length) return null;
  const row = (r: Recommendation, what: string, stop: () => Promise<void>, said: string) => (
    <div key={r.group.id} className="row">
      <button className="grow wait-list-name" onClick={() => nav.push({ name: 'item', groupId: r.group.id })} aria-label={`${r.group.name}: open its page`}>
        {r.group.name}
      </button>
      <button
        className="btn small"
        aria-label={`Stop ${what} ${r.group.name}`}
        onClick={async () => {
          await stop();
          nav.toast(said);
        }}
      >
        Stop
      </button>
    </div>
  );
  return (
    <div className="auto-adds">
      <div className="auto-adds-head">
        <span className="eyebrow">Added for you</span>
        {weekly.length > 0 && plan && (
          <button className="link-btn small" onClick={() => setChanging(true)}>
            Big shop: {DAY_NAMES[plan.day]}
            {plan.every > 1 ? `, every ${plan.every} weeks` : ''}
          </button>
        )}
      </div>
      {weekly.length > 0 && (
        <div className="card flush">
          <div className="row">
            <span className="row-tile" data-tone="green" aria-hidden="true">
              <Icon name="refresh" size={20} />
            </span>
            <span className="grow">
              <span className="title">{everyWords(plan?.every ?? 1)}</span>
              <span className="small">
                {count(weekly.length)}
                {plan ? `, back on the list ${addNight(plan.day)}` : ''}
              </span>
            </span>
          </div>
          {weekly.map((r) =>
            row(r, 'adding', () => setWeekly(r.group.id, false), `${r.group.name} is no longer added ${everyWords(plan?.every ?? 1).toLowerCase()}`),
          )}
        </div>
      )}
      {waiting.length > 0 && (
        <div className="card flush">
          <div className="row">
            <span className="row-tile" data-tone="amber" aria-hidden="true">
              <Icon name="tag" size={20} />
            </span>
            <span className="grow">
              <span className="title">Waiting for a special</span>
              <span className="small">{count(waiting.length)}, added when the price drops</span>
            </span>
          </div>
          {waiting.map((r) => row(r, 'waiting for a special on', () => setWaitingForSpecial(r.group.id, false), `No longer waiting for a special on ${r.group.name}`))}
        </div>
      )}
      {changing && <ShopDaySheet plan={plan} onClose={() => setChanging(false)} onSaved={() => setChanging(false)} />}
    </div>
  );
}
