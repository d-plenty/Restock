// 0.20.3: the boxes for where an item goes, one look in both places they're used:
// - an item's page (ItemAutoCard): Now, When it's on special, Every week. Each is a switch that
//   turns green as it's tapped and is saved straight away; nothing leaves the page.
// - adding something (WhereTo): Pantry, Shopping list, On special, Every week. Tick any number, then
//   Done; nothing is added until then. On special and Every week need the item kept, so they tick
//   Pantry and hold it on. (They replace "Add to pantry", "Add to shopping list" and "Add to both".)
// The first time Every week is picked, ShopDaySheet asks which day the big shop is and how often.
import { useState, type ReactNode } from 'react';
import { useLive } from '../lib/useLive';
import { addNight, DAY_NAMES, DEFAULT_DAY, everyWords, setShopPlan, shopPlan, type Every, type ShopPlan } from '../lib/weekly';
import { Icon, Sheet } from './components';

/** One box: an icon, what it is, a line under it, and a tick when it's on. */
export function OptionTile({ icon, title, sub, on, onClick, disabled, held, tall }: { icon: string; title: string; sub: ReactNode; on: boolean; onClick: () => void; disabled?: boolean; /** on, and can't be turned off here */ held?: boolean; tall?: boolean }) {
  return (
    <button type="button" className={`opt-tile${tall ? ' tall' : ''}`} aria-pressed={on} aria-disabled={held || undefined} disabled={disabled} onClick={onClick}>
      <span className="opt-tile-icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <span className="opt-tile-text">
        <span className="title">{title}</span>
        <span className="small">{sub}</span>
      </span>
      {on && (
        <span className="opt-tile-tick" aria-hidden="true">
          <Icon name="check" size={20} />
        </span>
      )}
    </button>
  );
}

// Monday first, as a week is read; the plan keeps JavaScript's day numbers (0 is Sunday).
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const EVERY: Every[] = [1, 2, 3, 4];

/** "What day is your big shop?", and how often. Saturday, every week, unless a plan says otherwise. */
export function ShopDaySheet({ plan, onSaved, onClose }: { plan?: ShopPlan; onSaved: (p: ShopPlan) => void; onClose: () => void }) {
  const [day, setDay] = useState(plan?.day ?? DEFAULT_DAY);
  const [every, setEvery] = useState<Every>(plan?.every ?? 1);
  const [saving, setSaving] = useState(false);
  return (
    <Sheet title="What day is your big shop?" onClose={onClose}>
      <p className="small" style={{ margin: 0 }}>
        Restock puts your regular items back on the list after it, ready for next time.
      </p>
      <div className="day-grid" role="group" aria-label="Shopping day">
        {WEEK.map((d) => (
          <button key={d} type="button" className="chip" aria-pressed={day === d} aria-label={DAY_NAMES[d]} onClick={() => setDay(d)}>
            {DAY_NAMES[d].slice(0, 3)}
          </button>
        ))}
      </div>
      <div className="eyebrow">Every</div>
      <div className="day-grid" role="group" aria-label="How often">
        {EVERY.map((n) => (
          <button key={n} type="button" className="chip" aria-pressed={every === n} onClick={() => setEvery(n)}>
            {n === 1 ? '1 week' : `${n} weeks`}
          </button>
        ))}
      </div>
      <div className="card" role="status">
        <strong>
          You shop on {DAY_NAMES[day]}
          {every > 1 ? `, every ${every} weeks` : ''}.
        </strong>
        <span className="small">They go back on your list {addNight(day)}, unless they're already there.</span>
      </div>
      <button
        className="btn primary block"
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          try {
            onSaved(await setShopPlan(day, every));
          } finally {
            setSaving(false);
          }
        }}
      >
        Save
      </button>
      <p className="small" style={{ margin: 0, textAlign: 'center' }}>
        Change it any time in Settings, Shopping list and receipts.
      </p>
    </Sheet>
  );
}

/** "Added after each Saturday shop" / "Added after every 2nd Saturday shop": the line under Every week. */
export function weeklySub(plan: ShopPlan | undefined): string {
  if (!plan) return 'Added after each big shop';
  const day = DAY_NAMES[plan.day];
  return plan.every === 1 ? `Added after each ${day} shop` : `Added after your ${day} shop, every ${plan.every} weeks`;
}

export interface Where {
  pantry: boolean;
  list: boolean;
  special: boolean;
  weekly: boolean;
}

/** In words, where it will go: "Goes to your pantry and the list every week." */
export function whereWords(w: Where, place: string, plan?: ShopPlan): string {
  const parts = [
    ...(w.pantry || w.special || w.weekly ? [place] : []),
    ...(w.list ? ['this trip’s list'] : []),
    ...(w.special ? ['the list when it’s on special'] : []),
    ...(w.weekly ? [`the list ${everyWords(plan?.every ?? 1).toLowerCase()}`] : []),
  ];
  if (!parts.length) return 'Pick where it should go.';
  return `Goes to ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.`;
}

/**
 * Adding something: where should it go? Four boxes, any number of them, then Done.
 * `start` is what's ticked to begin with (Pantry, from "Add to pantry"; nothing, from Home).
 */
export function WhereTo({ place, pantryTitle, start, keep, busy, blocked, onDone }: { /** "your pantry" */ place: string; /** "Pantry", or the tab's name */ pantryTitle: string; start?: Partial<Where>; /** it's always kept (something added by hand): the pantry stays ticked */ keep?: boolean; busy?: boolean; blocked?: boolean; onDone: (w: Where) => void }) {
  const [w, setW] = useState<Where>({ pantry: false, list: false, special: false, weekly: false, ...start });
  const [asking, setAsking] = useState(false);
  const plan = useLive(shopPlan, []) ?? undefined;
  const kept = keep || w.special || w.weekly;
  const shown: Where = { ...w, pantry: w.pantry || kept };
  const none = !shown.pantry && !shown.list;
  return (
    <div className="card where-to">
      <div className="where-to-head">
        <strong>Where should it go?</strong>
        <span className="small">Pick one or more. Nothing is added until you tap Done.</span>
      </div>
      <div className="where-grid">
        <OptionTile tall icon="pantry" title={pantryTitle} sub={keep ? 'Where it’s kept' : kept ? 'Needed for what you picked' : 'Keep it, watch its price'} on={shown.pantry} held={kept} onClick={() => !kept && setW({ ...w, pantry: !w.pantry })} />
        <OptionTile tall icon="cart" title="Shopping list" sub="For this trip" on={w.list} onClick={() => setW({ ...w, list: !w.list })} />
        <OptionTile tall icon="tag" title="On special" sub="Added when the price drops" on={w.special} onClick={() => setW({ ...w, special: !w.special, pantry: true })} />
        <OptionTile
          tall
          icon="refresh"
          title={everyWords(plan?.every ?? 1)}
          sub={weeklySub(plan)}
          on={w.weekly}
          onClick={() => {
            if (w.weekly) setW({ ...w, weekly: false });
            else if (plan) setW({ ...w, weekly: true, pantry: true });
            else setAsking(true);
          }}
        />
      </div>
      <p className="small where-to-says" role="status">
        {whereWords(shown, place, plan)}
      </p>
      <button className="btn primary block" disabled={none || busy || blocked} onClick={() => onDone(shown)}>
        {busy ? 'Adding…' : 'Done'}
      </button>
      {asking && (
        <ShopDaySheet
          onClose={() => setAsking(false)}
          onSaved={() => {
            setAsking(false);
            setW({ ...w, weekly: true, pantry: true });
          }}
        />
      )}
    </div>
  );
}

/** Settings → Shopping list and receipts: the big shop's day and how often, and changing them. */
export function BigShopRow() {
  const plan = useLive(shopPlan, []) ?? undefined;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="row" data-search="weekly every week big shop shopping day saturday how often fortnight fortnightly regular staples repeat recurring automatic" onClick={() => setOpen(true)}>
        <span className="grow">
          <span className="title">Big shop day</span>
          <span className="small">
            {plan ? `${DAY_NAMES[plan.day]}, ${everyWords(plan.every).toLowerCase()}. Every-week items go back on the list ${addNight(plan.day)}.` : 'Not set. For items you add every week.'}
          </span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
      {open && <ShopDaySheet plan={plan} onClose={() => setOpen(false)} onSaved={() => setOpen(false)} />}
    </>
  );
}
