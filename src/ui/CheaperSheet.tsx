import { useState, type ReactNode } from 'react';
import { cheaperInstead, type Cheaper } from '../lib/cheaper';
import { getSettings } from '../lib/db';
import { keepOnListUndoable } from '../lib/listActions';
import { money } from '../lib/units';
import type { Option, Recommendation } from '../lib/verdict';
import { chainName } from '../shops';
import { ChainDot, Icon, Sheet } from './components';

// 1.0.0: adding one shop's product on purpose (a card on a shop's specials page, a shop's row on an
// item's page) keeps it at that shop (listActions.keepOnList). When another of the item's products is
// cheaper for the same amount, this asks first: the cheaper one, or this one anyway. It always asks
// (no "don't ask again" here); Settings → Shopping list turns it off (settings.cheaperAsk).

interface Asking {
  rec: Pick<Recommendation, 'group' | 'options'>;
  chosen: Option;
  c: Cheaper;
}

/** add(rec, option): keeps it on the list, or asks first when another is cheaper. `sheet` goes in the screen. */
export function useKeepOnList(after?: () => void): { add: (rec: Pick<Recommendation, 'group' | 'options'>, o: Option) => Promise<void>; sheet: ReactNode } {
  const [asking, setAsking] = useState<Asking>();
  const add = async (rec: Pick<Recommendation, 'group' | 'options'>, o: Option) => {
    const ask = (await getSettings()).cheaperAsk !== false;
    const c = ask ? cheaperInstead(rec, o) : undefined;
    if (c) {
      setAsking({ rec, chosen: o, c });
      return;
    }
    await keepOnListUndoable(rec.group, o);
    after?.();
  };
  const pick = async (o: Option) => {
    const a = asking;
    setAsking(undefined);
    if (!a) return;
    await keepOnListUndoable(a.rec.group, o);
    after?.();
  };
  const sheet = asking ? <CheaperSheet asking={asking} onPick={(o) => void pick(o)} onClose={() => setAsking(undefined)} /> : null;
  return { add, sheet };
}

function CheaperSheet({ asking, onPick, onClose }: { asking: Asking; onPick: (o: Option) => void; onClose: () => void }) {
  const { chosen, c } = asking;
  const there = chainName(c.better.product.chain);
  const here = chainName(chosen.product.chain);
  return (
    <Sheet title={`Cheaper at ${there}`} onClose={onClose}>
      <p className="small" style={{ marginTop: 0 }}>
        For the same amount, {there} works out about {money(c.saving)} cheaper.
      </p>
      <div className="card flush">
        <div className="row">
          <ChainDot chain={chosen.product.chain} />
          <span className="grow">
            <span className="title" style={{ fontSize: 15 }}>
              {here}: {chosen.product.name}
            </span>
            <span className="small num">{c.mine}</span>
          </span>
        </div>
        <div className="row">
          <ChainDot chain={c.better.product.chain} />
          <span className="grow">
            <span className="title" style={{ fontSize: 15 }}>
              {there}: {c.better.product.name}
            </span>
            <span className="small num">{c.theirs}</span>
          </span>
        </div>
      </div>
      <button className="btn primary" onClick={() => onPick(c.better)}>
        <Icon name="cartPlus" size={18} /> Add {there}&rsquo;s instead
      </button>
      <button className="btn" onClick={() => onPick(chosen)}>
        Add {here}&rsquo;s anyway
      </button>
      <p className="small" style={{ marginBottom: 0 }}>
        Whichever you pick stays at that shop on your list. Turn this off in Settings → Shopping list.
      </p>
    </Sheet>
  );
}
