import type { ReactNode } from 'react';
import { ownSearch, type ListHit } from '../lib/ownSearch';
import type { Recommendation } from '../lib/verdict';
import { LIST_NAMES } from '../shops';
import type { ListEntry } from '../types';
import { Icon, Thumb } from './components';
import { useNav } from './nav';
import { RecRow } from './simple';
import { Stepper } from './Stepper';

// 1.0.0: what a search finds among your own things (lib/ownSearch.ts), on Home and in the shopping
// list's add box: "In your pantry", then "On your shopping lists", then the way on to the shops.
// Pantry rows are the Pantry's own: the cart (or how many) puts it on the list, a tap opens it.

export function OwnResults({ typed, recs, entries, more, none }: { typed: string; recs: Recommendation[]; entries: ListEntry[]; /** Under the results: the way on (Add to pantry). */ more: ReactNode; /** Nothing of yours matched: the big box instead. */ none: ReactNode }) {
  const found = ownSearch(typed, recs, entries);
  const open = entries.filter((e) => !e.checked && e.groupId);
  const lineOf = new Map(open.map((e) => [e.groupId!, e]));
  if (!found.pantry.length && !found.lists.length) return <div className="own-results">{none}</div>;
  return (
    <div className="own-results" aria-label="Your own things that match">
      {found.pantry.length > 0 && (
        <>
          <div className="eyebrow">In your pantry</div>
          <div className="card flush" role="list" aria-label="In your pantry">
            {found.pantry.map((r) => (
              <RecRow key={r.group.id} rec={r} listed={lineOf.get(r.group.id)?.id} entry={lineOf.get(r.group.id)} />
            ))}
          </div>
        </>
      )}
      {found.lists.length > 0 && <ListHits hits={found.lists} />}
      {more}
    </div>
  );
}

/** "On your shopping lists": the lines a search found, how many of each, and a tap opens the item. */
export function ListHits({ hits }: { hits: ListHit[] }) {
  const nav = useNav();
  return (
    <>
      <div className="eyebrow">On your shopping lists</div>
      <div className="card flush" role="list" aria-label="On your shopping lists">
        {hits.map(({ entry, rec, section }) => {
          const name = rec?.group.name ?? entry.text;
          return (
            <div key={entry.id} className="row" role="listitem">
              <Thumb src={rec ? (rec.best ?? rec.options[0])?.product.imageUrl : entry.product?.imageUrl} />
              <button className="grow linkish own-line" onClick={() => (rec ? nav.push({ name: 'item', groupId: rec.group.id }) : nav.setTab('list'))} aria-label={`${name}, on your ${LIST_NAMES[section]} list: open`}>
                <span className="title clip" style={{ fontSize: 15 }}>
                  {name}
                </span>
                <span className="small clip">
                  <Icon name="cart" size={14} /> {LIST_NAMES[section]} list
                </span>
              </button>
              <Stepper e={entry} name={name} small />
            </div>
          );
        })}
      </div>
    </>
  );
}
