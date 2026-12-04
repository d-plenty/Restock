// 0.20.3: the boxes for where an item goes, one look in both places they're used:
// - an item's page (ItemAutoCard): Now, When it's on special, Every week. Each is a switch that
//   turns green as it's tapped and is saved straight away; nothing leaves the page.
// - adding something (WhereTo): Pantry, Shopping list, On special, Every week. Tick any number, then
//   Done; nothing is added until then. On special and Every week need the item kept, so they tick
//   Pantry and hold it on. (They replace "Add to pantry", "Add to shopping list" and "Add to both".)
// The first time Every week is picked, ShopDaySheet asks which day the big shop is and how often.
// 1.0.0: with a second repeat (every 2 weeks, say), its own box beside Every week; one or the other.
import { useState, type ReactNode } from 'react';
import { useLive } from '../lib/useLive';
import { addNight, DAY_NAMES, DEFAULT_DAY, everyWords, firstShopOf, repeatOf, setShopPlan, shopPlan, type Every, type ShopPlan, type Which } from '../lib/weekly';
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

/** "6 Dec": a short date. */
const short = (d: Date) => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

/**
 * "What day is your big shop?", and how often. Saturday, every week, unless a plan says otherwise.
 * 1.0.0: and a second repeat on the same day (every 2 weeks, say). The first time, both are on (every
 * week, and every 2 weeks) and either can be changed; a phone that already had a plan gets the second
 * off until it's turned on here. For the second: is it first bought at this coming shop, or the next?
 */
export function ShopDaySheet({ plan, onSaved, onClose }: { plan?: ShopPlan; onSaved: (p: ShopPlan) => void; onClose: () => void }) {
  const [day, setDay] = useState(plan?.day ?? DEFAULT_DAY);
  const [every, setEvery] = useState<Every>(plan?.every ?? 1);
  const [two, setTwo] = useState(plan ? !!plan.second : true);
  const [every2, setEvery2] = useState<Every>(plan?.second?.every ?? 2);
  const [start, setStart] = useState<'this' | 'next'>();
  const [saving, setSaving] = useState(false);
  const [now] = useState(() => new Date());
  const thisShop = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((day - now.getDay() + 7) % 7));
  const nextShop = new Date(thisShop.getFullYear(), thisShop.getMonth(), thisShop.getDate() + 7);
  // unchanged: the second keeps its weeks, unless asked again
  const keeps = !!plan?.second && plan.day === day && plan.second.every === every2 && !start;
  const firstShop = keeps && plan?.second ? firstShopOf(day, plan.second) : undefined;
  const clash = two && every2 === every;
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
          <button key={n} type="button" className="chip" aria-pressed={every === n}
            onClick={() => {
              setEvery(n);
              // the two repeats can't be the same: the second moves out of the way
              if (every2 === n) setEvery2(n === 1 ? 2 : 1);
            }}
          >
            {n === 1 ? '1 week' : `${n} weeks`}
          </button>
        ))}
      </div>
      <label className="row" style={{ paddingLeft: 0, paddingRight: 0 }}>
        <span className="grow">
          <span className="title">A second repeat</span>
          <span className="small">For things you buy less often, like every 2 weeks. Each item uses one or the other.</span>
        </span>
        <input type="checkbox" className="switch" checked={two} onChange={(e) => setTwo(e.target.checked)} aria-label="A second repeat" />
      </label>
      {two && (
        <>
          <div className="eyebrow">Second repeat, every</div>
          <div className="day-grid" role="group" aria-label="Second repeat, how often">
            {EVERY.map((n) => (
              <button key={n} type="button" className="chip" aria-pressed={every2 === n} disabled={n === every} onClick={() => setEvery2(n)}>
                {n === 1 ? '1 week' : `${n} weeks`}
              </button>
            ))}
          </div>
          {!keeps && (
            <>
              <div className="eyebrow">First bought at</div>
              <div className="two" role="group" aria-label="Second repeat, first bought at">
                <button type="button" className="chip" aria-pressed={(start ?? 'next') === 'this'} onClick={() => setStart('this')}>
                  This {DAY_NAMES[day]}, {short(thisShop)}
                </button>
                <button type="button" className="chip" aria-pressed={(start ?? 'next') === 'next'} onClick={() => setStart('next')}>
                  Next {DAY_NAMES[day]}, {short(nextShop)}
                </button>
              </div>
            </>
          )}
        </>
      )}
      <div className="card" role="status">
        <strong>
          You shop on {DAY_NAMES[day]}
          {every > 1 ? `, every ${every} weeks` : ''}.
        </strong>
        <span className="small">
          Regular items go back on your list {addNight(day)}, unless they&rsquo;re already there.
          {two && !clash
            ? ` ${everyWords(every2)} items are first bought ${keeps && firstShop ? `on ${short(firstShop)}` : (start ?? 'next') === 'this' ? `this ${DAY_NAMES[day]}` : `next ${DAY_NAMES[day]}`}, then every ${every2 === 1 ? 'week' : `${every2} weeks`}.`
            : ''}
        </span>
        {clash && <span className="small">The two repeats need to be different.</span>}
      </div>
      <button
        className="btn primary block"
        disabled={saving || clash}
        onClick={async () => {
          setSaving(true);
          try {
            onSaved(await setShopPlan(day, every, two ? (keeps ? undefined : { every: every2, start: start ?? 'next' }) : null));
          } finally {
            setSaving(false);
          }
        }}
      >
        Save
      </button>
      <p className="small" style={{ margin: 0, textAlign: 'center' }}>
        Change it any time in Settings, Shopping list.
      </p>
    </Sheet>
  );
}

/** "Added after each Saturday shop" / "Added after every 2nd Saturday shop": the line under Every week. */
export function weeklySub(plan: ShopPlan | undefined, which: Which = 1): string {
  const rp = plan && repeatOf(plan, which);
  if (!rp) return 'Added after each big shop';
  const day = DAY_NAMES[rp.day];
  return rp.every === 1 ? `Added after each ${day} shop` : `Added after your ${day} shop, every ${rp.every} weeks`;
}

export interface Where {
  pantry: boolean;
  list: boolean;
  special: boolean;
  weekly: boolean;
  /** 1.0.0: the second repeat (every 2 weeks, say). One repeat or the other. */
  weekly2?: boolean;
}

/** In words, where it will go: "Goes to your pantry and the list every week." */
export function whereWords(w: Where, place: string, plan?: ShopPlan): string {
  const parts = [
    ...(w.pantry || w.special || w.weekly || w.weekly2 ? [place] : []),
    ...(w.list ? ['this trip’s list'] : []),
    ...(w.special ? ['the list when it’s on special'] : []),
    ...(w.weekly ? [`the list ${everyWords(plan?.every ?? 1).toLowerCase()}`] : []),
    ...(w.weekly2 && plan?.second ? [`the list ${everyWords(plan.second.every).toLowerCase()}`] : []),
  ];
  if (!parts.length) return 'Pick where it should go.';
  return `Goes to ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.`;
}

/**
 * Adding something: where should it go? Four boxes, any number of them, then Done.
 * `start` is what's ticked to begin with (Pantry, from "Add to pantry"; nothing, from Home).
 */
export function WhereTo({ place, pantryTitle, start, keep, busy, blocked, onDone }: { /** "your pantry" */ place: string; /** "Pantry", or the tab's name */ pantryTitle: string; start?: Partial<Where>; /** it's always kept (something added by hand): the pantry stays ticked */ keep?: boolean; busy?: boolean; blocked?: boolean; onDone: (w: Where) => void }) {
  const [w, setW] = useState<Where>({ pantry: false, list: false, special: false, weekly: false, weekly2: false, ...start });
  const [askFor, setAskFor] = useState<Which>(1);
  const [asking, setAsking] = useState(false);
  const plan = useLive(shopPlan, []) ?? undefined;
  const kept = keep || w.special || w.weekly || !!w.weekly2;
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
            else if (plan) setW({ ...w, weekly: true, weekly2: false, pantry: true });
            else {
              setAskFor(1);
              setAsking(true);
            }
          }}
        />
        {plan?.second && (
          <OptionTile
            tall
            icon="refresh"
            title={everyWords(plan.second.every)}
            sub={weeklySub(plan, 2)}
            on={!!w.weekly2}
            onClick={() => setW({ ...w, weekly2: !w.weekly2, weekly: w.weekly2 ? w.weekly : false, pantry: true })}
          />
        )}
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
            setW({ ...w, weekly: askFor === 1, weekly2: askFor === 2, pantry: true });
          }}
        />
      )}
    </div>
  );
}

/** Settings → Shopping list: the big shop's day and how often, and changing them. */
export function BigShopRow() {
  const plan = useLive(shopPlan, []) ?? undefined;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="row" data-search="weekly every week big shop shopping day saturday how often fortnight fortnightly regular staples repeat recurring automatic" onClick={() => setOpen(true)}>
        <span className="grow">
          <span className="title">Big shop day</span>
          <span className="small">
            {plan
              ? `${DAY_NAMES[plan.day]}, ${everyWords(plan.every).toLowerCase()}${plan.second ? ` and ${everyWords(plan.second.every).toLowerCase()}` : ''}. Regular items go back on the list ${addNight(plan.day)}.`
              : 'Not set. For items you add every week.'}
          </span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
      {open && <ShopDaySheet plan={plan} onClose={() => setOpen(false)} onSaved={() => setOpen(false)} />}
    </>
  );
}
