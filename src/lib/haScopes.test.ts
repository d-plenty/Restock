// 1.0.2: more than one Home Assistant list. The first one sorted by Restock (as before) or paired with
// a tab; each other list paired with a tab: only that tab's lines, matched to that tab's items, and
// what matches nothing stays on that tab's list.
import { describe, expect, it } from 'vitest';
import { cleanMore, cleanTab, emptyState, haListFor, haScopes, inScope, syncRound, type HaApi, type HaItem, type HaScope, type HaState, type Line, type Store } from './haSync';

class FakeList implements HaApi {
  list: HaItem[] = [];
  n = 0;
  constructor(readonly name: string) {}
  async items() {
    return this.list.map((i) => ({ ...i }));
  }
  async add(summary: string) {
    this.list.push({ uid: `${this.name}${++this.n}`, summary, status: 'needs_action' });
  }
  async update(uid: string, patch: { rename?: string; status?: HaItem['status'] }) {
    const i = this.list.find((x) => x.uid === uid)!;
    if (patch.rename !== undefined) i.summary = patch.rename;
    if (patch.status) i.status = patch.status;
  }
  async remove(uids: string[]) {
    this.list = this.list.filter((i) => !uids.includes(i.uid));
  }
  seed(summary: string) {
    this.list.push({ uid: `${this.name}${++this.n}`, summary, status: 'needs_action' });
  }
  summaries() {
    return this.list.map((i) => i.summary).sort();
  }
}

type Row = Line & { section: string };
/** One Restock database, seen by each list through its scope (as dbStore does). */
class Db {
  rows: Row[] = [];
  items: { id: string; name: string; section: string }[] = [];
  states = new Map<string, HaState>();
  n = 0;
  where(r: Row) {
    return (r.groupId ? this.items.find((i) => i.id === r.groupId)?.section : undefined) ?? r.section;
  }
  store(scope: HaScope): Store {
    return {
      lines: async () => this.rows.filter((r) => inScope(r.id, this.where(r), scope)).map((r) => ({ ...r })),
      items: async () => this.items,
      aliases: async () => ({}),
      addLine: async (l, uid) => {
        const id = uid ? `ha-${scope.entity}-${uid}` : `r${++this.n}`;
        if (!this.rows.some((r) => r.id === id)) this.rows.push({ id, ...l, section: l.section ?? 'pantry' });
        return id;
      },
      updateLine: async (id, patch) => void Object.assign(this.rows.find((r) => r.id === id)!, patch),
      removeLines: async (ids) => void (this.rows = this.rows.filter((r) => !ids.includes(r.id))),
      loadState: async () => structuredClone(this.states.get(scope.entity) ?? emptyState()),
      saveState: async (s) => void this.states.set(scope.entity, structuredClone(s)),
    };
  }
  line(text: string, section: string, groupId?: string) {
    this.rows.push({ id: `r${++this.n}`, text, qty: 1, checked: false, section: section as Row['section'], groupId });
  }
  on(section: string) {
    return this.rows.filter((r) => this.where(r) === section).map((r) => `${r.text}${r.groupId ? ' →' + r.groupId : ''}`).sort();
  }
}

async function both(db: Db, lists: Record<string, FakeList>, config: Parameters<typeof haScopes>[0]) {
  for (const scope of haScopes(config)) await syncRound(lists[scope.entity], db.store(scope), 0, scope);
}

describe('1.0.2: the lists as saved', () => {
  it('keeps a to-do list and a tab each, none twice, not the first list or its tab', () => {
    expect(
      cleanMore(
        [
          { entity: 'todo.bunnings', tab: 'c1' },
          { entity: 'todo.bunnings', tab: 'c2' },
          { entity: 'todo.pets', tab: 'c1' },
          { entity: 'todo.shopping_list', tab: 'keg' },
          { entity: 'todo.chemist', tab: 'pantry' },
          { entity: 'light.kitchen', tab: 'keg' },
          { entity: 'todo.bottle_o', tab: 'general' },
          { entity: 'todo.pets', tab: 'pets' },
          'nonsense',
        ],
        { entity: 'todo.shopping_list', tab: 'pantry' },
      ),
    ).toEqual([
      { entity: 'todo.bunnings', tab: 'c1' },
      { entity: 'todo.pets', tab: 'pets' },
    ]);
    expect(cleanMore(undefined, { entity: 'todo.x' })).toEqual([]);
    expect(cleanTab('c3')).toBe('c3');
    expect(cleanTab('general')).toBeUndefined();
  });
  it('the first list is sorted as before, leaving out tabs paired with other lists', () => {
    expect(haScopes({ entity: 'todo.shopping_list' })).toEqual([{ entity: 'todo.shopping_list' }]);
    expect(haScopes({ entity: 'todo.shopping_list', more: [{ entity: 'todo.bottle_o', tab: 'keg' }] })).toEqual([
      { entity: 'todo.shopping_list', skip: ['keg'] },
      { entity: 'todo.bottle_o', tab: 'keg', more: true },
    ]);
    expect(haScopes({ entity: 'todo.shopping_list', tab: 'pantry' })[0]).toEqual({ entity: 'todo.shopping_list', tab: 'pantry' });
  });
  it('haListFor: a paired list stays on its tab, matched or not', () => {
    const drill = { id: 'g1', name: 'Drill bits', section: 'c1' };
    expect(haListFor([drill], { entity: 'todo.b', tab: 'c1' })).toEqual({ found: [drill], section: 'c1' });
    expect(haListFor([], { entity: 'todo.b', tab: 'c1' })).toEqual({ found: [], section: 'c1' });
    const beer = { id: 'g2', name: 'Beer', section: 'keg' };
    expect(haListFor([beer], { entity: 'todo.s', skip: ['keg'] })).toEqual({ found: [], section: 'general' });
    expect(haListFor([beer])).toEqual({ found: [beer], section: 'keg' });
  });
});

describe('1.0.2: Shopping with Pantry, Bunnings with Tools', () => {
  const config = { entity: 'todo.shopping_list', tab: 'pantry', more: [{ entity: 'todo.bunnings', tab: 'c1' }] };
  const setup = () => {
    const db = new Db();
    db.items.push({ id: 'milk', name: 'Milk', section: 'pantry' }, { id: 'drill', name: 'Drill bits', section: 'c1' });
    const lists = { 'todo.shopping_list': new FakeList('s'), 'todo.bunnings': new FakeList('b') };
    return { db, lists };
  };

  it('each list comes onto its own tab: matched, or at the bottom unlinked', async () => {
    const { db, lists } = setup();
    lists['todo.shopping_list'].seed('Milk');
    lists['todo.bunnings'].seed('Drill bits');
    lists['todo.bunnings'].seed('Sandpaper');
    // "Milk" said on the Bunnings list is still Bunnings' (the Tools tab has no milk).
    lists['todo.bunnings'].seed('Milk');
    await both(db, lists, config);
    expect(db.on('pantry')).toEqual(['Milk →milk']);
    expect(db.on('c1')).toEqual(['Drill bits →drill', 'Milk', 'Sandpaper']);
    expect(db.on('general')).toEqual([]);
  });

  it("Restock's own lines go to their tab's list only", async () => {
    const { db, lists } = setup();
    db.line('Milk', 'pantry', 'milk');
    db.line('Screws', 'c1');
    db.line('Paper towel', 'general');
    await both(db, lists, config);
    expect(lists['todo.shopping_list'].summaries()).toEqual(['Milk']);
    expect(lists['todo.bunnings'].summaries()).toEqual(['Screws']);
  });

  it('nothing doubles over more rounds, and a tick goes both ways on the right list', async () => {
    const { db, lists } = setup();
    lists['todo.bunnings'].seed('Sandpaper');
    db.line('Screws', 'c1');
    for (let i = 0; i < 3; i++) await both(db, lists, config);
    expect(lists['todo.bunnings'].summaries()).toEqual(['Sandpaper', 'Screws']);
    expect(db.on('c1')).toEqual(['Sandpaper', 'Screws']);
    expect(lists['todo.shopping_list'].list).toEqual([]);
    db.rows.find((r) => r.text === 'Screws')!.checked = true;
    await both(db, lists, config);
    expect(lists['todo.bunnings'].list.find((i) => i.summary === 'Screws')!.status).toBe('completed');
    lists['todo.bunnings'].list.find((i) => i.summary === 'Sandpaper')!.status = 'completed';
    await both(db, lists, config);
    expect(db.rows.find((r) => r.text === 'Sandpaper')!.checked).toBe(true);
  });
});

describe('1.0.2: one list (the default) works as it always has', () => {
  it('sorts into the tab it matches, General when nothing does', async () => {
    const db = new Db();
    db.items.push({ id: 'milk', name: 'Milk', section: 'pantry' }, { id: 'beer', name: 'Beer', section: 'keg' });
    const lists = { 'todo.shopping_list': new FakeList('s') };
    lists['todo.shopping_list'].seed('Milk');
    lists['todo.shopping_list'].seed('Beer');
    lists['todo.shopping_list'].seed('Light globes');
    await both(db, lists, { entity: 'todo.shopping_list' });
    expect(db.on('pantry')).toEqual(['Milk →milk']);
    expect(db.on('keg')).toEqual(['Beer →beer']);
    expect(db.on('general')).toEqual(['Light globes']);
  });
  it('with Bottle shop paired with its own list, the first list leaves Bottle shop alone', async () => {
    const db = new Db();
    db.items.push({ id: 'beer', name: 'Beer', section: 'keg' });
    db.line('Wine', 'keg');
    const lists = { 'todo.shopping_list': new FakeList('s'), 'todo.bottle_o': new FakeList('k') };
    lists['todo.shopping_list'].seed('Beer');
    const config = { entity: 'todo.shopping_list', more: [{ entity: 'todo.bottle_o', tab: 'keg' }] };
    await both(db, lists, config);
    expect(db.on('general')).toEqual(['Beer']);
    expect(lists['todo.bottle_o'].summaries()).toEqual(['Wine']);
    expect(lists['todo.shopping_list'].summaries()).toEqual(['Beer']);
  });
});
