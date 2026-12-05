import { takePendingJoin } from '../../lib/connections';
import { lastRestoreServer } from '../../lib/backup';
import { useResetOn } from '../useResetOn';
import { SettingsSideContext, useOpenSettingsPage, useSettingsSplit } from '../settingsSide';
import { isIos } from '../../lib/platform';
import { cleanSearch } from '../../lib/searchText';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { version } from '../../../package.json';
import legal from '../../lib/legal.json';
import { askLeave, confirmAction } from '../../lib/confirm';
import type { BackupSummary } from '../../lib/backup';
import { shareCsv } from '../../lib/csvExport';
import { RestockNative } from '../../lib/sql/native';
import { agoText, syncInfo, type SyncInfo } from '../../lib/sync';
import { isNative } from '../../stores/http';
import { allCards, allGiftCards, eraseEverything, priceHistorySpan } from '../../lib/db';
import { sharedOn } from '../../lib/priceShare';
import { SharedPricesSection } from './SharedPrices';
import { sendSpendingToServer, spendingOnServer } from '../../lib/spending';
// 0.9.5 (save): settings changed here wait for "Save settings" (settingsDraft.ts).
import { afterSave, canLeave, updateSettings } from '../../lib/settingsDraft';
import { PriceHelperSettings } from './PriceHelperSettings';
import { PriceHistorySettings } from './DayOne';
import { ShopData } from './ShopData';
import { Credits } from './Credits';
import { SaveBar, useSettingsDraft } from '../SaveBar';
import { loadDemo, removeDemo } from '../../lib/demo';
import { PICKS_TITLE } from '../../lib/makerPicks';
import { useLive, useDraftSettings } from '../../lib/useLive';
import { NameCard } from '../NameAsk';
import { money } from '../../lib/units';
import { STALE_DAYS } from '../../lib/verdict';
import { chainName, GOOD_SALE, GREAT_SALE, historyLabel, type Settings } from '../../types';
import { Brief, Explain, Icon, Logo, PageHero, TopBar, SearchField, More, ScreenWaiting } from '../components';
import { UnblockButton } from '../Unblock';
import { AccessibilitySettings, LookSettings } from './Look';
import { AnimationsSettings } from './Animations';
import { AutoBackupSettings } from './Backups';
import { SyncOverview } from './SyncOverview';
import { ReceiptsSettings } from './Receipts';
import { ReaderSettings } from '../ReaderDownload';
import { recallSummary } from './Recalls';
import { ComingSoon } from './Soon';
import { WidgetSettings } from './WidgetSettings';
import { tilesFor, tileStatus } from './Setup';
import { startTour } from '../Tour';
import { type StoreChain } from '../../lib/health';
import { CardsFile } from './CardsFile';
import { elsewhereFor, matchesSearch } from '../../lib/settingsSearch';
import { useNav } from '../nav';
import { betaOn, extrasAllowed, LOCKED_WORDS, usesExtras } from '../../lib/extras';
import { betaLock, setBeta } from '../../lib/extrasState';
import { activeSections, MAX_CUSTOM, SECTION_NAMES, searchChainsIn, type Section, withCustom } from '../../shops';
import { customsInUse, madeInUse, NewCustomSheet } from './CustomSections';
import { ExportSheet, pricesIn } from './BackupParts';
import { LegalSheet } from './Legal';
import { ImportSheet, RestoreSheet } from './Restore';
import { getHaConfig, haPhone, phoneLabel } from '../../lib/homeAssistant';
import { ConnectionsSheet, PriceCheckSettings, NotificationSettings, Fold } from './SettingsParts';
import { fromAStore } from '../../lib/updates';
import { BigShopRow } from '../WhereTo';
import { AboutPage } from './AboutPage';

/** Settings → Shopping list: how much shopping around has to save (0.9.0). */
const SHOP_AROUND_MINS = [0, 0.5, 1, 2, 5, 10];

/**
 * Search: shows only the settings whose words match, by hiding the rest of the page (a heading
 * that matches shows its whole section). Returns how many settings matched.
 */
function filterSettings(root: HTMLElement, query: string): number {
  const typed = cleanSearch(query);
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  // 0.20.2: a word that means the same finds it too ("internet" finds "online"), and a row's own extra
  // words count (data-search, on it or inside it), as do the labels of what's in it (lib/settingsSearch.ts).
  const hits = (el: Element) => {
    const extra = [el, ...el.querySelectorAll('[data-search], [aria-label]')].map((x) => `${x.getAttribute('data-search') ?? ''} ${x.getAttribute('aria-label') ?? ''}`).join(' ');
    return matchesSearch(`${el.textContent ?? ''} ${extra}`, typed);
  };
  const all = [...root.children] as HTMLElement[];
  for (const el of root.querySelectorAll<HTMLElement>('[data-hide]')) delete el.dataset.hide;
  if (!words.length) return -1;
  let count = 0;
  let section: HTMLElement[] = [];
  let heading: HTMLElement | undefined;
  const finish = () => {
    const whole = heading ? hits(heading) : false;
    let any = false;
    for (const el of section) {
      if (whole) {
        any = true;
        count++;
        continue;
      }
      if (el.classList.contains('card')) {
        let inCard = false;
        for (const child of [...el.children] as HTMLElement[]) {
          if (hits(child)) {
            inCard = true;
            count++;
          } else child.dataset.hide = '1';
        }
        if (!inCard) el.dataset.hide = '1';
        any ||= inCard;
      } else if (hits(el)) {
        any = true;
        count++;
      } else el.dataset.hide = '1';
    }
    if (heading && !any) heading.dataset.hide = '1';
  };
  for (const el of all) {
    if (el.dataset.keep || el.tagName === 'HEADER' || el.classList.contains('topbar')) continue;
    if (el.dataset.searchHide) {
      el.dataset.hide = '1';
      continue;
    }
    if (el.classList.contains('eyebrow')) {
      finish();
      section = [];
      heading = el;
    } else section.push(el);
  }
  finish();
  return count;
}

/** "Erase everything and start fresh" (0.8.2): asks twice, then wipes this phone and reopens Restock. */
async function eraseAll() {
  // 0.8.5: the owner phone can't just vanish, or nobody could add or remove phones again.
  if (isNative()) {
    const info = await syncInfo().catch(() => undefined);
    if (info?.paired && info.isOwner && (info.members ?? []).some((m) => !m.me)) {
      await confirmAction('Make another phone the owner first', {
        detail:
          'This is the household\'s owner phone. In Settings → Your data → Household sync → Phones and sharing, tap another phone and choose "Make this the owner phone", sync once, then erase this one. Or remove the other phones first.',
        action: 'OK',
        danger: false,
      });
      return;
    }
  }
  const first = await confirmAction('Erase everything on this phone?', {
    detail:
      "Every item, list, price, card, receipt and setting is deleted from this phone, you're signed out of the shops inside Restock, and it leaves your household if it's in one (and your Restock server, where what it moved stays). Other phones keep their things. Export a backup first if you might want any of it back.",
    action: 'Continue',
  });
  if (!first) return;
  const second = await confirmAction('Are you sure? This deletes all your data', {
    detail: "Restock will start again from its first screen. This can't be undone.",
    action: 'Erase everything',
  });
  if (!second) return;
  if (isNative()) {
    // 0.9.2: off the Restock server first, without bringing its photos back (they'd only be erased).
    await RestockNative.syncStopServer({ bringBack: false }).catch(() => undefined);
    // Tell the household this phone is going, if it's here; then stop everything in the background.
    await RestockNative.syncLeave().catch(() => undefined);
    await RestockNative.eraseNative().catch(() => undefined);
    await RestockNative.scheduleChecks({ enabled: false, intervalHours: 12 }).catch(() => undefined);
    await RestockNative.scheduleRecalls({ enabled: false }).catch(() => undefined);
    for (const dir of ['receipts', 'backups', 'cards']) await RestockNative.deleteAppDir({ path: dir }).catch(() => undefined);
  }
  await eraseEverything();
  try {
    localStorage.clear();
  } catch {
    // nothing kept there
  }
  // Let the last write land (the browser preview saves a moment later), then open Restock fresh.
  await new Promise((r) => setTimeout(r, 800));
  window.location.reload();
}

/**
 * Settings' own pages, each opened from a row on the main list (0.9.13). 0.9.14: grouped for
 * someone who just wants it to work: Your shops, Everyday, Your phone, Help, then Advanced.
 */
export type SettingsPage = 'a11y' | 'list' | 'receipts' | 'prices' | 'alerts' | 'yourdata' | 'data' | 'sync' | 'backups' | 'look' | 'animations' | 'privacy' | 'help' | 'about' | 'advanced';
const SETTINGS_PAGES: Record<SettingsPage, { title: string }> = {
  // 0.10.7: Accessibility, its own page (it was inside Look and accessibility)
  a11y: { title: 'Accessibility' },
  // 0.21.0: Shopping list and Receipts are two pages (they were one). Each page has one name, used on the
  // main list, in its title bar, on the card at its top and in search.
  list: { title: 'Shopping list' },
  receipts: { title: 'Receipts' },
  prices: { title: 'Prices and deals' },
  alerts: { title: 'Notifications' },
  // 1.1.0: Your data is how your data moves (Household sync and Backups, two pages inside it), named as in
  // the Plenty apps; what Restock has learned from the shops (it was called Your data) is Shop data.
  yourdata: { title: 'Your data' },
  data: { title: 'Shop data' },
  // 0.17.0: Sync and Backups are two pages (they were one)
  sync: { title: 'Household sync' },
  backups: { title: 'Backups' },
  look: { title: 'Make it yours' },
  // 0.18.1: opened from Make it yours
  animations: { title: 'Animations' },
  privacy: { title: 'Privacy and sharing' },
  help: { title: 'Help' },
  about: { title: 'About' },
  advanced: { title: 'Advanced' },
};
/**
 * The card at the top of each page (PageHero, 0.20.3). 0.21.0: its heading is the page's own name, the
 * same one the main list and the title bar use, and this is the line under it: what the page covers.
 * (The main list no longer describes each page; this does.) About has its own card (AboutPage).
 */
const PAGE_ABOUT: Record<Exclude<SettingsPage, 'about'>, string> = {
  list: 'Your big shop day, shopping around, and clearing what’s ticked.',
  receipts: 'Scanning and keeping receipts, how long they’re kept, and the photo reader.',
  prices: 'When Restock checks prices, how far back it looks, and how a special is judged.',
  alerts: 'What Restock tells you about: deals, catalogue day, recalls and reminders.',
  yourdata: 'How your data moves: keeping your household’s phones the same, and backups to go back to or move to a new phone.',
  data: 'What Restock has learned from the shops: your spending, prices over time, and what’s stored on this phone.',
  sync: 'Share with your household: phones on your Wi-Fi, a shared folder, your own Restock server, and Home Assistant.',
  backups: 'A copy to go back to, or to move to a new phone: export, import and automatic backups.',
  a11y: 'Make Restock easier to use: text size, contrast, spacing, bigger buttons and less motion.',
  look: 'Style, colours, dark mode, animations, the app icon and widgets.',
  animations: 'The opening animation and the holiday themes.',
  privacy: 'What stays on this phone, what you choose to share, and the privacy policy.',
  help: 'The tour, sample items, checking your shops, and getting in touch.',
  advanced: 'Extra shops and tabs, the testing tools, and erasing everything.',
};
/** 0.16.0: each row's icon tile on the main list: an icon, and its colour. */
type Tile = [icon: string, tone: 'green' | 'amber' | 'pink' | 'blue' | 'purple' | 'teal' | 'orange' | 'slate'];
const TILES_OF: Record<SettingsPage | 'cards' | 'feedback' | 'permissions', Tile> = {
  a11y: ['access', 'purple'],
  list: ['list', 'green'],
  receipts: ['receipt', 'teal'],
  prices: ['tag', 'amber'],
  alerts: ['bell', 'orange'],
  cards: ['card', 'blue'],
  yourdata: ['folder', 'green'],
  data: ['chart', 'teal'],
  sync: ['refresh', 'green'],
  backups: ['download', 'blue'],
  privacy: ['shield', 'slate'],
  permissions: ['lock', 'amber'],
  look: ['palette', 'pink'],
  animations: ['star', 'pink'],
  help: ['info', 'blue'],
  feedback: ['pencil', 'teal'],
  about: ['book', 'slate'],
  advanced: ['pack:tools', 'slate'],
};
/** 1.1.0: Your data's Household sync row: how the household stands, in a few words. */
export function syncStanding(info: SyncInfo | undefined): string {
  if (!info) return '';
  if (!info.paired && !info.server) return 'Not set up';
  const who = info.server ? (info.serverLabel || 'Your Restock server') : info.household || 'Your household';
  return info.lastSyncAt ? `${who} · synced ${agoText(info.lastSyncAt)}` : who;
}
/** 1.1.0: Your data's Backups row: when this phone last made one, and whether it does by itself. */
export function backupStanding(s: { lastBackupAt?: string; autoBackup?: { enabled?: boolean } }): string {
  const last = s.lastBackupAt ? `Last backup ${agoText(s.lastBackupAt)}` : 'No backup yet';
  return s.autoBackup?.enabled ? `${last} · automatic` : last;
}
/** The main list's groups of rows, in order (Feedback sits in Help; Advanced is last). */
// 0.11.1: Permissions is a row of its own under Your phone (it was inside Privacy and sharing).
const GROUPS: { title: string; pages: (SettingsPage | 'cards' | 'feedback' | 'permissions')[] }[] = [
  { title: 'Accessibility', pages: ['a11y'] },
  { title: 'Everyday', pages: ['list', 'receipts', 'prices', 'alerts', 'cards'] },
  // 1.1.0: Household sync and Backups are inside Your data.
  { title: 'Your phone', pages: ['yourdata', 'data', 'privacy', 'permissions', 'look'] },
  { title: 'Help', pages: ['help', 'feedback', 'about'] },
];

/**
 * 0.18.1: Settings side by side (an iPad held sideways, settingsSide.ts): the list on the left, the
 * page picked on the right (Make it yours to start with). Leaving a page with changes not saved
 * asks first, as Back does.
 */
function SettingsSplit() {
  const [side, setSide] = useState<SettingsPage>('look');
  const pick = (p: SettingsPage) => {
    if (p === side) return;
    void canLeave(askLeave).then((ok) => ok && setSide(p));
  };
  return (
    <SettingsSideContext.Provider value={(p) => pick(p as SettingsPage)}>
      <div className="settings-split">
        <SettingsBody onOpen={pick} current={side} />
        <SettingsBody key={side} page={side} side />
      </div>
    </SettingsSideContext.Provider>
  );
}

export function SettingsScreen({ page }: { page?: SettingsPage } = {}) {
  const split = useSettingsSplit();
  return !page && split ? <SettingsSplit /> : <SettingsBody page={page} />;
}

function SettingsBody({ page, side, onOpen, current }: { page?: SettingsPage; /** 0.18.1: the page on the right, side by side */ side?: boolean; onOpen?: (p: SettingsPage) => void; current?: SettingsPage }) {
  useSettingsDraft(); // 0.9.5 (save)
  const nav = useNav();
  const openPage = useOpenSettingsPage(); // 1.1.0: Your data's two pages, on the right while side by side
  const settings = useDraftSettings();
  const cardCount = useLive(async () => (await allCards()).length + (await allGiftCards()).length, []); // 0.9.6 (cards): loyalty and gift
  const sync = useLive(syncInfo, []);
  // 0.9.3: Sync now in Sync and backups shows its result straight away.
  const [syncNowInfo, setSyncShown] = useState<SyncInfo>();
  const syncShown = syncNowInfo ?? sync;
  // 0.10.7: More → Custom's sheet, from Settings too
  const [newCustom, setNewCustom] = useState(false);
  // …until the next look: then what's live again (leaving the household, say, shows straight away).
  useResetOn([sync], () => setSyncShown(undefined));
  // 0.9.1: how much price history a backup holds.
  const span = useLive(priceHistorySpan, []);
  const [reading, setReading] = useState<'privacy' | 'disclaimer'>();
  const [picking, setPicking] = useState<BackupSummary>();
  const [testing, setTesting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<number>();
  const screen = useRef<HTMLDivElement>(null);
  // 0.9.3: Home Assistant's row says whether it's on for this phone, or which phone does it.
  const ha = useLive(getHaConfig, []);
  const haWho = useLive(haPhone, []);
  const haSummary =
    haWho?.inHousehold && haWho.device && !haWho.mine
      ? `Syncs through ${phoneLabel(haWho.name)}`
      : ha?.enabled
        ? `On for this phone · ${ha.entity}`
        : 'Your shopping list in Home Assistant, both ways';
  useEffect(() => {
    if (!screen.current) return;
    // Searching looks inside the rows that fold away too.
    if (query.trim()) screen.current.querySelectorAll('details').forEach((d) => (d.open = true));
    setMatches(filterSettings(screen.current, query));
  }, [query, settings, cardCount]);
  if (!settings) return <ScreenWaiting title={page ? SETTINGS_PAGES[page].title : 'Settings'} />;
  // 0.9.13: searching the main list looks through every page (Advanced's testing features only once they're on).
  const all = !page && !!query.trim();
  const on = (p: SettingsPage | 'hub') => (p === 'hub' ? !page : page === p || all);
  // 0.21.0: the main list is names and icons only: each page says what it covers on the card at its top.
  // A row keeps a line only where it tells you something you'd otherwise have to open the page to learn.
  const pageSub = (p: SettingsPage | 'cards' | 'feedback' | 'permissions'): string => (p === 'cards' && cardCount ? `${cardCount} added` : '');
  const open = (p: SettingsPage | 'cards' | 'feedback' | 'permissions') =>
    onOpen && p !== 'cards' && p !== 'feedback' && p !== 'permissions'
      ? onOpen(p)
      : p === 'cards' ? nav.push({ name: 'cards' }) : p === 'feedback' ? nav.push({ name: 'feedback' }) : p === 'permissions' ? nav.push({ name: 'permissions' }) : nav.push({ name: 'settings', page: p });
  const titleOf = (p: SettingsPage | 'cards' | 'feedback' | 'permissions') =>
    p === 'cards' ? 'Cards' : p === 'feedback' ? 'Send feedback' : p === 'permissions' ? 'Permissions' : SETTINGS_PAGES[p].title;

  const row = (title: string, sub: string, onClick: () => void, tile?: Tile, here?: boolean, search?: string) => (
    <button className="row" onClick={onClick} aria-current={here ? 'page' : undefined} data-search={search}>
      {tile && (
        <span className="row-tile" data-tone={tile[1]} aria-hidden="true">
          <Icon name={tile[0]} size={20} />
        </span>
      )}
      <span className="grow">
        <span className="title">{title}</span>
        {sub && <span className="small">{sub}</span>}
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );

  return (
    <div className="screen" ref={screen}>
      <TopBar title={page ? SETTINGS_PAGES[page].title : 'Settings'} back={!side} />
      {/* 0.20.3: every page opens with the same card (About's is in AboutPage) */}
      {page && page !== 'about' && (
        <PageHero
          icon={TILES_OF[page][0]}
          tone={TILES_OF[page][1]}
          lead={SETTINGS_PAGES[page].title}
          sub={page === 'advanced' && !extrasAllowed() ? 'Erasing everything on this phone.' : PAGE_ABOUT[page]}
        />
      )}
      {!page && (
        <>
          <div data-keep="1">
            <SearchField placeholder="Search settings" aria-label="Search settings" value={query} onValue={setQuery} />
          </div>
          {query.trim() && matches === 0 && (
            <p className="small" data-keep="1">
              No settings match "{query.trim()}". Try another word for it, like "alerts", "colour", "backup" or "online".
            </p>
          )}
        </>
      )}
      {on('hub') && (
        <>
          {/* 0.16.0: what to call you, at the top */}
          {!query.trim() && <NameCard name={settings.myName} />}
          {/* 0.17.0: a setup checklist, only while there's something left to set up */}
          {((setupLeft) => setupLeft > 0 && (
            <div className="card flush">
              {row('Setup checklist', `${setupLeft} thing${setupLeft === 1 ? '' : 's'} left to set up`, () => nav.push({ name: 'setup' }), ['sliders', 'blue'])}
            </div>
          ))(tilesFor(settings).filter((t) => !tileStatus(settings, t.id, syncShown).ok).length)}
          <div className="eyebrow" id="s-stores">
            Your shops
          </div>
          <div className="card flush">
            {/* 0.9.8: one row per tab of My shops; sign-ins and stock are on each shop's own row there. 0.9.14: each says its tab. */}
            {row('Supermarkets (Pantry tab)', '', () => nav.push({ name: 'stores', section: 'pantry' }), ['shop', 'green'])}
            {/* 0.10.12: Beta is said on each one's page (and in Setup), not on these rows. */}
            {/* 0.12.0: Bottle shops and Chemists show once they're switched on; before that they're two of the starts under "Make a custom section" */}
            {/* 0.10.7: each custom section (Baby and Pets are custom sections now), then making another */}
            {/* 0.13.0: Bottle shop and Chemist are two of them, under whatever they're called now */}
            {madeInUse(settings).map((c) => row(SECTION_NAMES[c], '', () => nav.push({ name: 'stores', section: c }), ['tag', 'amber']))}
            {/* 0.20.1: only with Extra shops and tabs on (Settings → Advanced) */}
            {betaOn(settings) && (customsInUse(settings).length < MAX_CUSTOM || !settings.sections.keg || !settings.sections.pharmacy) &&
              row('Create a custom tab', '', () => setNewCustom(true), ['plus', 'purple'])}
          </div>
          {newCustom && <NewCustomSheet onClose={() => setNewCustom(false)} />}
          {/* 0.13.1: inventory (how much of each thing is at home), off until it's turned on, tab by tab */}
          <div className="eyebrow" id="s-inventory">
            Inventory
          </div>
          <div className="card flush">
            {row('Inventory', '', () => nav.push({ name: 'inventorySettings' }), ['box', 'orange'])}
          </div>
        </>
      )}
      {/* 1.1.0: searching finds the pages too, by their name or what their card says they cover (Shop data, About…). */}
      {all && (
        <>
          <div className="eyebrow">Pages</div>
          <div className="card flush">
            {[...GROUPS.flatMap((g) => g.pages), 'sync' as const, 'backups' as const, 'animations' as const, 'advanced' as const].map((p) => (
              <Fragment key={p}>
                {row(
                  titleOf(p),
                  p === 'sync' || p === 'backups' ? 'In Your data' : p === 'animations' ? 'In Make it yours' : '',
                  () => open(p),
                  TILES_OF[p],
                  false,
                  p === 'cards' ? 'loyalty gift' : p === 'feedback' ? 'bug report contact' : p === 'permissions' ? 'camera location notifications allow' : p === 'about' ? 'version licence credits' : PAGE_ABOUT[p],
                )}
              </Fragment>
            ))}
          </div>
        </>
      )}
      {/* 0.20.2: settings that live somewhere else (a shop's own sheet, the list's View options, Resync): found by the search, and a tap opens the place */}
      {all &&
        ((found) =>
          found.length > 0 && (
            <>
              <div className="eyebrow">Elsewhere in Restock</div>
              <div className="card flush">
                {found.map((e) => (
                  <button key={e.id} className="row" data-search={e.words} onClick={() => ('tab' in e.go ? nav.setTab(e.go.tab) : nav.push(e.go))}>
                    <span className="grow">
                      <span className="title">{e.title}</span>
                      <span className="small">{e.sub}</span>
                    </span>
                    <Icon name="chevron" size={18} />
                  </button>
                ))}
              </div>
            </>
          ))(elsewhereFor(query, { beta: betaOn(settings), household: !!syncShown?.paired, store: !extrasAllowed() }))}
      {/* 0.9.13: everything else is a row that opens its own page. */}
      {!page && !query.trim() && (
        <>
          {GROUPS.map((g) => (
            <Fragment key={g.title}>
              <div className="eyebrow" data-search-hide="1">
                {g.title}
              </div>
              <div className="card flush" data-search-hide="1">
                {g.pages.map((p) => (
                  <Fragment key={p}>{row(titleOf(p), pageSub(p), () => open(p), TILES_OF[p], p === current || (p === 'yourdata' && (current === 'sync' || current === 'backups')))}</Fragment>
                ))}
              </div>
            </Fragment>
          ))}
          <div className="card flush" data-search-hide="1">
            {row(SETTINGS_PAGES.advanced.title, '', () =>
              open('advanced'), TILES_OF.advanced,
            )}
          </div>
        </>
      )}
      {on('list') && (
        <>
          <div className="eyebrow" id="s-list">
            Shopping list
          </div>
          <div className="card flush">
            {/* 0.20.3: which day the big shop is, and how often: when "every week" items go back on the list (lib/weekly.ts) */}
            <BigShopRow />
            <label className="row field-row">
              <span className="grow">
                <span className="title">Shop around if it saves at least</span>
                <span className="small">
                  The least a second shop has to save you to be worth the stop.{' '}
                  <More title="Shop around if it saves at least">
                    <p>Below this, a shop that has everything on your list is recommended instead, so you're not making extra stops for a few cents.</p>
                  </More>
                </span>
                <select
                  className="input"
                  value={String(settings.shopAroundMin ?? 1)}
                  onChange={(e) => void updateSettings({ shopAroundMin: Number(e.target.value) })}
                  aria-label="Shop around if it saves at least"
                >
                  {SHOP_AROUND_MINS.map((v) => (
                    <option key={v} value={String(v)}>
                      {v === 0 ? 'Any saving' : money(v)}
                      {v === 1 ? ' (default)' : ''}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            {/* 1.0.0: "Cheaper at Coles" when one shop's product is added and another is cheaper (CheaperSheet.tsx). This phone's own. */}
            <label className="row" data-search="cheaper another shop ask pop up warn">
              <span className="grow">
                <span className="title">Tell me if another shop is cheaper</span>
                <span className="small">
                  <Brief title="Tell me if another shop is cheaper">
                    When you add a deal from one shop and another shop has it cheaper for the same amount, Restock asks which you&rsquo;d like. Off, it adds what you picked without asking.
                  </Brief>
                </span>
              </span>
              <input
                type="checkbox"
                className="switch"
                checked={settings.cheaperAsk !== false}
                onChange={(e) => void updateSettings({ cheaperAsk: e.target.checked ? undefined : false }, { local: true })}
                aria-label="Tell me if another shop is cheaper"
              />
            </label>
            {/* 0.10.2: how shopping mode starts (picking one there saves it here too). */}
            <label className="row field-row">
              <span className="grow">
                <span className="title">In shopping mode, start with</span>
                <span className="small"><Brief title="In shopping mode, start with">How each shop's items are sorted when you start shopping. Aisle numbers come from your Coles branch.</Brief></span>
                <select
                  className="input"
                  value={settings.shopSort ? `${settings.shopSort.by}${settings.shopSort.down ? '-down' : ''}` : 'aisle'}
                  onChange={(e) => {
                    const v = e.target.value;
                    void updateSettings({ shopSort: { by: v.startsWith('aisle') ? 'aisle' : (v as 'category' | 'az'), ...(v === 'aisle-down' ? { down: true } : {}) } });
                  }}
                  aria-label="In shopping mode, start with"
                >
                  <option value="aisle">Aisle, 1 to 50 (default)</option>
                  <option value="aisle-down">Aisle, 50 to 1</option>
                  <option value="category">Category (your aisle groups)</option>
                  <option value="az">A–Z</option>
                </select>
              </span>
            </label>
          </div>
        </>
      )}
      {/* 0.21.0: Receipts is a page of its own (it was the second half of Shopping list and receipts) */}
      {on('receipts') && (
        <>
          <div className="eyebrow" id="s-receipts">
            Receipts
          </div>
          <ReceiptsSettings settings={settings} />
          <ReaderSettings />
        </>
      )}
      {on('prices') && (
        <>
          <div className="eyebrow" id="s-checks">
            Price checks
          </div>
          <PriceCheckSettings settings={settings} />
          {/* 0.9.14: one setting for how far back, and Judge new items from day one under it (DayOne.tsx). */}
          <div className="eyebrow" id="s-history">
            Price history
          </div>
          <PriceHistorySettings settings={settings} />
          <Explain title="How Restock judges a special">
            {/* 0.9.0: says what the code does (verdict.ts computeStats and judge). */}
            <p>
              Each product's <strong>usual price</strong> is the middle of the regular prices Restock has seen for it over the history you keep (
              {historyLabel(settings.historyWeeks)}
              {settings.historyWeeks === 8 ? ' unless you change it' : ''}). Until it has seen one at a regular price, it goes by the shop's "was" price.
              {sharedOn(settings) ? ' For its first 4 weeks or so, shared prices fill in.' : ''} Member prices only count if you've added that
              shop's card.
            </p>
            <p>
              Only this week's specials (Wednesday to Tuesday) count as on special. An older special, or a lower price last checked over {STALE_DAYS} days
              ago, isn't called a deal until prices are checked again.
            </p>
            <p>
              Small saving: any drop under {GOOD_SALE * 100}% · On special: {GOOD_SALE * 100}%+ · Great deal: {GREAT_SALE * 100}%+. "Wait" means it's been at
              least 5% cheaper recently (never at half price or better). Each pantry item picks which of these send an alert.
            </p>
            <p>
              Multi-buys like "2 for $5" count at their price each ($2.50), and your shopping list only uses that price when you're buying the full set.
              Swaps to bigger packs only happen for items you've said yes to bulk packs.
            </p>
          </Explain>
        </>
      )}
      {on('alerts') && (
        <>
          <div className="eyebrow" id="s-alerts">
            Notifications
          </div>
          <NotificationSettings settings={settings} />
          <div className="eyebrow" id="s-recalls">
            Recall alerts
          </div>
          <div className="card flush">{row('Recall alerts', recallSummary(settings), () => nav.push({ name: 'recalls' }))}</div>
        </>
      )}
      {/* 1.1.0: Your data, how your data moves: Household sync and Backups, each its own page, with how each stands. */}
      {page === 'yourdata' && (
        <>
          <div className="card flush">
            {row(SETTINGS_PAGES.sync.title, syncStanding(syncShown), () => openPage('sync'), TILES_OF.sync)}
            {row(SETTINGS_PAGES.backups.title, backupStanding(settings), () => openPage('backups'), TILES_OF.backups)}
          </div>
          <p className="small group-note">Sync keeps your phones the same, mistakes included. Keep a backup too.</p>
        </>
      )}
      {/* 0.9.14: spending, prices over time and what's stored (ShopData.tsx), as on the server's Shop data page. */}
      {page === 'data' && <ShopData />}
      {on('sync') && (
        <>
          {/* 0.9.1: sync and backups in one place. 0.17.0: two pages: Sync keeps phones the same; Backups are how you go back. */}
          <div className={all ? 'eyebrow' : 'sr-only'} id="s-sync" data-search="your data">
            Household sync
          </div>
          {/* 0.9.3: the household on top, how the phones sync, then backups. Any of the three counts as kept elsewhere. */}
          <SyncOverview settings={settings} info={syncShown} onInfo={setSyncShown} haSummary={haSummary} />
          {/* 0.10.0: with a Restock server, Shop data can show the household's figures from it. */}
          {syncShown?.server && syncShown.serverApi === 3 && (
            <div className="card flush">
              <label className="check">
                <input
                  type="checkbox"
                  className="switch"
                  checked={spendingOnServer(settings)}
                  onChange={async (e) => {
                    const server = e.target.checked;
                    // 0.18.1: turning it off is asked about first
                    if (!server) {
                      const ok = await confirmAction('Stop sharing your spending?', {
                        detail:
                          "Shop data then shows only what this phone worked out, and keeps it here. What it sent before stays on the server, in the household's figures. Turn it back on any time.",
                        action: 'Stop sharing',
                        danger: false,
                      });
                      if (!ok) return;
                    }
                    await updateSettings({ yourData: { server } });
                    if (server)
                      await afterSave('spending', () =>
                        void sendSpendingToServer()
                          .then((n) => n && nav.toast(`Sent ${n} earlier purchase${n === 1 ? '' : 's'} to your Restock server`))
                          .catch((err) => nav.toast(err instanceof Error ? err.message : String(err))),
                      );
                  }}
                />
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <span className="title" style={{ fontSize: 15 }}>
                    Share my spending with the server
                  </span>
                  <span className="small">
                    {spendingOnServer(settings) ? "On · the household's spending, on every phone." : 'Off · only this phone’s, kept here.'}{' '}
                    <More title="Share my spending with the server">
                      <p>On: Shop data shows your household&rsquo;s spending from your Restock server, the same on every phone. This phone&rsquo;s earlier spending goes to it once.</p>
                      <p>Off: Shop data shows only what this phone worked out, and keeps it here. What it sent before stays on the server.</p>
                    </More>
                  </span>
                </span>
              </label>
            </div>
          )}
          <p className="small group-note">Sync keeps your phones the same, mistakes included. Keep a backup too (Settings → Your data → Backups).</p>
        </>
      )}
      {on('backups') && (
        <>
          <div className={all ? 'eyebrow' : 'sr-only'} id="s-backups" data-search="your data">
            Backups
          </div>
          <div className="card flush">
            <button className="row" onClick={() => setExporting(true)}>
              <span className="grow">
                <span className="title">Export data</span>
                <span className="small">A backup file, or straight to another phone. {pricesIn(settings, span)}</span>
              </span>
            </button>
            <button className="row" onClick={() => setImporting(true)}>
              <span className="grow">
                <span className="title">Import data</span>
                <span className="small">From a backup file or another phone</span>
              </span>
            </button>
          </div>
          <AutoBackupSettings settings={settings} />
          {/* 0.20.2: Move your cards (it was at the bottom of the Cards screen) */}
          <CardsFile />
          <div className="card flush">
            <button
              className="row"
              onClick={async () => {
                try {
                  await shareCsv();
                } catch (e) {
                  nav.toast(`Couldn't make the spreadsheets: ${e instanceof Error ? e.message : e}`);
                }
              }}
            >
              <span className="grow">
                <span className="title">Export as spreadsheets (CSV)</span>
                <span className="small">Your pantry, list and price history, for any spreadsheet app.</span>
              </span>
            </button>
          </div>
        </>
      )}
      {on('a11y') && <AccessibilitySettings settings={settings} />}
      {on('animations') && (
        <>
          <div className={all ? 'eyebrow' : 'sr-only'} id="s-animations">
            Animations
          </div>
          <AnimationsSettings settings={settings} setLook={(patch) => updateSettings({ look: { ...settings.look, ...patch } })} />
        </>
      )}
      {on('look') && (
        <>
          {/* 0.10.8: on its own page the title already says it (only shown when searching all of Settings) */}
          <div className={all ? 'eyebrow' : 'sr-only'} id="s-look">
            Make it yours
          </div>
          <LookSettings settings={settings} />
          <div className={all ? 'eyebrow' : 'sr-only'} id="s-widgets">
            Home screen widgets
          </div>
          {isIos() ? (
            // Not on iPhone and iPad yet: the row is there, greyed.
            <div className="card" aria-disabled="true" style={{ opacity: 0.55 }}>
              <span className="title">Home screen widgets</span>
              <span className="small">Coming to iPhone and iPad.</span>
            </div>
          ) : (
            <Fold title="Home screen widgets" sub="Deals, shopping list and quick actions">
              <WidgetSettings settings={settings} />
            </Fold>
          )}
        </>
      )}
      {on('privacy') && (
        <>
          {/* 0.11.1: the policy and fine print first; Permissions and Feedback have rows of their own in Settings now */}
          <div className="card flush">
            {row('Privacy policy', `Updated ${legal.updated}`, () => setReading('privacy'))}
            {row('Fine print', 'Not affiliated with the shops, no warranty', () => setReading('disclaimer'))}
          </div>
          <PrivacySharing settings={settings} />
        </>
      )}
      {on('help') && (
        <>
          <div className="eyebrow" id="s-tour">
            Try it out
          </div>
          <div className="card flush">
            {/* 0.13.0: the makers' own pantry, to add from (also offered at the bottom of the Pantry) */}
            {row(PICKS_TITLE, 'The pantry of the two people who make Restock: add what you would use', () => nav.push({ name: 'picks' }))}
            {settings.demoLoaded ? (
              <button
                className="row"
                onClick={async () => {
                  await removeDemo();
                  nav.toast('Sample items removed');
                }}
              >
                <span className="grow">
                  <span className="title" style={{ color: 'var(--red-ink)' }}>
                    Remove sample items
                  </span>
                  <span className="small">Your own items stay</span>
                </span>
              </button>
            ) : (
              <button
                className="row"
                onClick={async () => {
                  await loadDemo();
                  nav.toast('Sample items added');
                }}
              >
                <span className="grow">
                  <span className="title">Add sample items</span>
                  <span className="small">Twenty example items, to see how it works</span>
                </span>
              </button>
            )}
            <button
              className="row"
              onClick={async () => {
                nav.pop();
                await startTour();
              }}
            >
              <span className="grow">
                <span className="title">Take the tour again</span>
                <span className="small">A look round with sample items, removed when it ends</span>
              </span>
            </button>
          </div>
          <div className="eyebrow" id="s-help">
            Something not working?
          </div>
          <div className="card flush">
            {row("What's new", `What changed in Restock ${version} and the versions before it`, () => nav.push({ name: 'whatsnew' }))}
            {row('Check my shops are working', 'Tries a search at each of your shops and shows what happens', () => setTesting(true))}
            {row('Send feedback', 'Good or bad, tell us what works and what doesn’t. Screenshots welcome.', () => nav.push({ name: 'feedback' }))}
            <a className="row" href="https://github.com/plentysoftware/Restock/issues" target="_blank" rel="noreferrer">
              <span className="grow">
                <span className="title">Restock on GitHub</span>
                <span className="small">Known problems, and reporting one if you have a GitHub account</span>
              </span>
              <Icon name="external" size={18} />
            </a>
          </div>
        </>
      )}
      {on('about') && (
        <>
          <AboutPage settings={settings} onWhatsNew={() => nav.push({ name: 'whatsnew' })} onRead={setReading} />
          <div className="eyebrow" id="s-credits">
            Credits
          </div>
          <Fold title="Credits and thanks" sub="The open data and open-source code Restock is built with">
            <Credits />
          </Fold>
          <div className="eyebrow" id="s-soon">
            Coming soon
          </div>
          <Fold title="What's planned" sub={fromAStore() ? 'What Restock is getting next' : 'The App Store and Google Play, F-Droid, and more'}>
            <ComingSoon />
          </Fold>
        </>
      )}
      {(page === 'advanced' || all) && (
        <BetaGate settings={settings} searching={all}>
          <div className="eyebrow" id="s-diag">
            Diagnostics
          </div>
          <div className="card flush">
            {row('Diagnostics', 'Shop test, what went wrong lately, the search test and search details', () => nav.push({ name: 'diagnostics' }))}
            <details className="pick-more fold-inline">
              <summary>
                <span className="grow">Shop connections</span>
                <Icon name="chevron" size={18} />
              </summary>
              <label className="check">
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <span className="title" style={{ fontSize: 15 }}>
                    Shop connections
                  </span>
                  <span className="small">
                    <Brief title="Shop connections">Automatic asks shops directly and switches to a hidden in-app browser if that fails. Coles always uses the browser.</Brief>
                  </span>
                </span>
                <select
                  className="input"
                  style={{ width: 'auto' }}
                  value={settings.connection}
                  onChange={(e) => updateSettings({ connection: e.target.value as Settings['connection'] })}
                  aria-label="Shop connections"
                >
                  <option value="auto">Automatic</option>
                  <option value="browser">Always browser</option>
                </select>
              </label>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <span className="grow" style={{ minWidth: 200 }}>
                  <span className="title">Shop keeps saying it's blocked?</span>
                  <span className="small">Unblock it: open its website here once and do its check (a tick box or puzzle) yourself.</span>
                </span>
              </div>
              {shopGroups(settings).map(({ section, chains }) => (
                <div key={section} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 14px 12px' }}>
                  <span className="eyebrow" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Icon name={section} size={15} /> {GROUP_LABEL[section]}
                  </span>
                  <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {chains.map((c) => (
                      <UnblockButton key={c} chain={c} small label={chainName(c)} />
                    ))}
                  </span>
                </div>
              ))}
            </details>
          </div>
          {/* 0.9.11: a spare phone that collects Coles and Woolworths prices for the shared history. */}
          <Fold title="Price helper phone" sub={settings.priceHelper?.enabled ? 'On' : 'Off'}>
            <PriceHelperSettings settings={settings} />
          </Fold>
        </BetaGate>
      )}
      {(page === 'advanced' || all) && (
        <>
          <div className="eyebrow" id="s-erase">
            Start fresh
          </div>
          <div className="card flush">
            <button className="row" onClick={() => void eraseAll()}>
              <Icon name="trash" size={18} />
              <span className="grow">
                <span className="title" style={{ color: 'var(--red-ink)' }}>
                  Erase everything and start fresh
                </span>
                <span className="small">Deletes everything on this phone. It can't be undone.</span>
              </span>
            </button>
          </div>
        </>
      )}
      {!page && (
        <>
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 8 }}>
            <Logo size={40} />
          </div>
          <p className="small" style={{ textAlign: 'center' }}>
            Restock {version} · free and open source
            <br />
            Your data stays on this phone, and your household's phones and server only if you share
            <br />
            <a href="https://github.com/plentysoftware/Restock" target="_blank" rel="noreferrer">
              Source code and bug reports on GitHub
            </a>
          </p>
        </>
      )}
      {/* 0.9.5 (save): "Unsaved changes · Save settings", above the tabs. */}
      <SaveBar />
      {reading && <LegalSheet doc={reading} onClose={() => setReading(undefined)} />}
      {testing && <ConnectionsSheet settings={settings} onClose={() => setTesting(false)} />}
      {exporting && <ExportSheet onClose={() => setExporting(false)} onDone={(m) => nav.toast(m)} />}
      {importing && (
        <ImportSheet
          onClose={() => setImporting(false)}
          onError={(m) => nav.toast(m)}
          onPicked={(sum) => {
            setImporting(false);
            setPicking(sum);
          }}
        />
      )}
      {picking && (
        <RestoreSheet
          summary={picking}
          onClose={() => setPicking(undefined)}
          onDone={(what, whole) => {
            setPicking(undefined);
            nav.toast(whole ? what : `Replaced your ${what}`);
            // 0.18.3: Connections brought a code for the Restock server: join with it now.
            const server = lastRestoreServer();
            const code = server === 'join' ? takePendingJoin() : undefined;
            if (code) return nav.push({ name: 'restockServer', code });
            if (server === 'ask') return nav.toast('Your Restock server came with the backup. Ask an admin for a code to join it.');
            if (whole) return;
            // 0.8.2: backups never hold the household; offer to join it again.
            void syncInfo().then(async (i) => {
              if (i.paired || !isNative()) return;
              const join = await confirmAction('Sync this phone with your household?', {
                detail: "Backups don't include the household, so a restored phone joins again with a new code from the owner phone.",
                action: 'Join a household',
                danger: false,
              });
              if (join) nav.push({ name: 'sync' });
            });
          }}
        />
      )}
    </div>
  );
}

/**
 * 0.9.13: Settings → Privacy and sharing. What stays on this phone, what goes where, and 0.10.0's
 * Shared prices (SharedPrices.tsx): one switch for Judge new items from day one and Send prices back.
 */
function PrivacySharing({ settings }: { settings: Settings }) {
  return (
    <>
      <div className="eyebrow" id="s-privacy">
        What stays on this phone
      </div>
      <div className="card">
        <p className="small" style={{ margin: 0 }}>Everything stays on this phone unless you set up sharing.{' '}<More title="What stays on this phone"><p>Your pantry, shopping lists, cards, receipts, what you spend, the prices you type in and the items you track stay on this phone. They only go
          to your own household's phones, your own Restock server or Home Assistant if you set those up (Sync), and into backups you make.</p></More></p>
      </div>
      {/* 0.10.0: one switch for getting and sending shared prices (SharedPrices.tsx). */}
      <SharedPricesSection settings={settings} />
    </>
  );
}

/**
 * Settings → Advanced: Extra shops and tabs, one switch (this phone's own; lib/extras.ts). 0.20.1:
 * it's what custom tabs and every shop besides Coles, Woolworths and Aldi are behind, with the
 * diagnostics, shop connections and price helper phone it always had. Off on a new phone. Turning
 * it off puts the tabs and shops away (nothing is deleted); it can't be turned off while the
 * household or its server needs it on, and says why. Erase everything is under it, outside the
 * switch, so it's always there.
 */
function BetaGate({ settings, searching, children }: { settings: Settings; searching: boolean; children: ReactNode }) {
  const nav = useNav();
  const on = betaOn(settings);
  const lock = useLive(betaLock, [on]);
  const [why, setWhy] = useState<string>();
  const set = async (enabled: boolean) => {
    setWhy(undefined);
    if (!enabled) {
      if (lock) return setWhy(LOCKED_WORDS[lock]);
      if (
        usesExtras(settings) &&
        !(await confirmAction('Turn extra shops and tabs off?', {
          detail: 'Your custom tabs and the shops besides Coles, Woolworths and Aldi are put away, with everything in them. Nothing is deleted: turn this back on and they come back.',
          action: 'Turn off',
          danger: false,
        }))
      )
        return;
    }
    const r = await setBeta(enabled);
    if (!r.ok) return setWhy(LOCKED_WORDS[r.locked]);
    nav.toast(enabled ? 'Extra shops and tabs are on. Create a custom tab from More; the other shops are in Settings, Your shops.' : 'Extra shops and tabs are off. Nothing was deleted.');
  };
  // 0.20.3: Google Play's and the App Store's copies have no such switch, and none of what's behind it
  if (!extrasAllowed()) return null;
  return (
    <>
      {/* 0.20.2: the switch itself comes up in a search too (it was left out, so "beta" found nothing while it was off) */}
      {searching && <div className="eyebrow">Advanced</div>}
      <div className="card flush" data-search="beta testing experimental custom tabs other shops costco iga bunnings chemist bottle shop baby pets add a shop diagnostics">
        <label className="check">
          <input type="checkbox" className="switch" checked={on} aria-describedby="beta-about" onChange={(e) => void set(e.target.checked)} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title">Extra shops and tabs</span>
            <span className="small" id="beta-about">
              {on ? 'On' : 'Off'}. Custom tabs and every shop besides Coles, Woolworths and Aldi, with the testing and repair tools.{' '}
              <More title="Extra shops and tabs">
                <p>
                  Restock 1.0 is the official version, with the Pantry and three shops: Coles, Woolworths and Aldi. Everything else is still being tested, so it&rsquo;s behind this switch:
                </p>
                <p>
                  <strong>Custom tabs</strong> (More, Create a custom tab): bottle shop, chemist, baby, pets, automotive, tools, office or your own.
                </p>
                <p>
                  <strong>Every other shop</strong>: Costco, IGA, the bottle shops and chemists, the shops under each custom tab, and shops you add yourself.
                </p>
                <p>
                  <strong>Testing and repair tools</strong>: diagnostics, shop connections and the price helper phone, below.
                </p>
                <p>
                  They may not always work right. A search may find nothing, miss products or show an old price, so check the price at the shop before you rely on it.
                </p>
                <p>
                  Off on a new phone. Turning it off puts your custom tabs and other shops away with everything in them, and turning it on again brings them back; nothing is deleted. It stays on while your household or your Restock server uses it, because those tabs and shops are shared.
                </p>
              </More>
            </span>
          </span>
        </label>
        {(why || (on && lock)) && (
          <p className="small" role={why ? 'alert' : undefined} style={{ margin: '0 14px 12px' }}>
            {why ?? LOCKED_WORDS[lock!]}
          </p>
        )}
      </div>
      {on && children}
    </>
  );
}

/** Try each store and show whether it works, how long it took, or what went wrong. */
export const GROUP_LABEL: Record<Section, string> = withCustom({ pantry: 'Groceries', keg: 'Bottle shop', pharmacy: 'Chemist' }, (n) => n);

/** The shops you use, by tab (one per website, so Liquorland's three shops show once). Tabs that are off are left out. */
export function shopGroups(settings: Settings): { section: Section; chains: StoreChain[] }[] {
  return activeSections(settings)
    .map((section) => ({ section, chains: searchChainsIn(settings.enabledChains, section) }))
    .filter((g) => g.chains.length > 0);
}

