import { NotHereBanner } from '../IosWhy';
import { isIos } from '../../lib/platform';
import { useEffect, useState } from 'react';
import { confirmAction } from '../../lib/confirm';
import {
  DEFAULT_LIST,
  getHaConfig,
  getHaStatus,
  haAvailable,
  haPhone,
  haTokenSaved,
  onHaStatus,
  phoneLabel,
  removeHaToken,
  runHaSync,
  saveHaConfig,
  saveHaToken,
  takeHomeAssistant,
  testHomeAssistant,
  tidyAddress,
  cleanToken,
  type HaHouse,
  type HaPhone,
  type HaStatus,
} from '../../lib/homeAssistant';
import { MIN_HA_VERSION, tooOld } from '../../lib/haSync';
import { agoText } from '../../lib/sync';
import { useLive } from '../../lib/useLive';
import { PageHero, LoadingBar, TopBar, More, ScreenWaiting } from '../components';
import { useNav } from '../nav';
// 0.9.5 (save): the switch, the list and the address wait for Save settings; Test connection and Sync now run straight away.
import { saveFirst, stage, staged } from '../../lib/settingsDraft';
import { SaveBar, useDraftState, useSettingsDraft } from '../SaveBar';
import { webLink } from '../../lib/site';
import { getSettings } from '../../lib/db';
import { activeSections, SECTION_NAMES, type Section } from '../../shops';
import { HA_MORE_MAX, type HaMore } from '../../lib/haSync';

/** 1.0.2: the lists as they'll be once saved: the first one, its tab ('' = sorted for you), and the others. */
interface Lists {
  entity: string;
  tab: string;
  more: HaMore[];
}

/**
 * 0.9.4: which of the page's three states (design section 9): a phone household (or a phone on its
 * own) runs its own as in 0.9.3; in a house the server handles it, or it's to be set up there.
 */
export function pageState(who: Pick<HaPhone, 'house'>): 'phone' | 'server' | 'setUpOnServer' {
  if (!who.house) return 'phone';
  return who.house.serverRuns ? 'server' : 'setUpOnServer';
}

/** 0.9.4: in a phone household, once it's linked. */
export function NotServerWide() {
  return (
    <div className="banner grey" role="note" style={{ gap: 6 }}>
      <strong>This isn't server-wide.</strong>
      <span style={{ fontSize: 13 }}>It's just this phone and the phones paired with it.</span>
    </div>
  );
}

/** The server's page: at home, and away from home if it has an address for that. */
function ServerLinks({ house: raw }: { house: HaHouse }) {
  // 0.10.1: only a web address is a link.
  const house = { home: webLink(raw.home), away: webLink(raw.away) };
  if (!house.home && !house.away) return null;
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {house.home && (
        <a className="btn small" href={house.home} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
          Open your server’s page
        </a>
      )}
      {house.away && house.away !== house.home && (
        <a className="btn small" href={house.away} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
          Away from home
        </a>
      )}
    </div>
  );
}

/**
 * 0.9.4: in a house (the household's owner is a Restock server), Home Assistant runs only on the
 * server (design D12): this phone can't run its own. Either the server runs it (and this page says
 * so, with a link to the server's page, and no controls), or nobody does yet (set it up there).
 */
export function InHouse({ house, saved }: { house: HaHouse; saved: boolean }) {
  const nav = useNav();
  const server = house.name ? `your server, ${house.name}` : 'your server';
  const remove = async () => {
    const ok = await confirmAction('Remove the token from this phone?', {
      detail: "In a server household this phone doesn't use it. To stop the token working altogether, delete it in Home Assistant too (your profile → Security).",
      action: 'Remove',
    });
    if (!ok) return;
    await removeHaToken();
    nav.toast('Token removed');
  };
  return (
    <div className="screen">
      <TopBar title="Home Assistant" />
      {pageState({ house }) === 'server' ? (
        <div className="banner grey" role="status" style={{ gap: 8 }}>
          <strong>Home Assistant is handled by {server}</strong>
          <span style={{ fontSize: 13 }}>Your server keeps one Home Assistant shopping list for every phone. Nothing to set up here.{' '}<More title="Home Assistant on your server"><p>Every phone and browser on your server shares one Home Assistant shopping list. Your server keeps it in step all the time, so there’s
            nothing to set up on this phone. To change the address, the list or the token, use your server’s page.</p></More></span>
          <ServerLinks house={house} />
        </div>
      ) : (
        <div className="banner grey" role="status" style={{ gap: 8 }}>
          <strong>Set it up on your server’s page</strong>
          <span style={{ fontSize: 13 }}>In a server household, Home Assistant runs on your server. Open your server’s page.{' '}<More title="Home Assistant on your server"><p>In a server household, Home Assistant runs on your server, so every phone and browser shares one list. This phone can’t run its own.
            Open your server’s page and go to Home Assistant.</p></More></span>
          <ServerLinks house={house} />
        </div>
      )}
      {saved && !house.serverRuns && (
        <div className="card" style={{ gap: 8 }}>
          <span className="small">A Home Assistant token from before is still saved on this phone. It isn’t used here any more.</span>
          <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => void remove()}>
            Remove the token
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 0.9.3: Settings → Home Assistant. The grocery list both ways with a Home Assistant to-do list,
 * straight from this phone (homeAssistant.ts). Not part of setup: not everyone has Home Assistant.
 * One phone per household does it: turning it on here when another phone does asks to move it.
 * 0.9.4: in a phone household it says it isn't server-wide; in a house, InHouse.
 */
export function HomeAssistantScreen() {
  useSettingsDraft(); // 0.9.5 (save)
  useDraftState(); // shows what's waiting to be saved (staged)
  const nav = useNav();
  const config = useLive(getHaConfig, []);
  const saved = useLive(haTokenSaved, []);
  const who = useLive(haPhone, []);
  const settings = useLive(getSettings, []);
  const [status, setStatus] = useState<HaStatus>();
  const [address, setAddress] = useState<string>();
  const [token, setToken] = useState('');
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<'test' | 'sync' | 'save'>();
  const [tested, setTested] = useState<{ version?: string; lists: { id: string; name: string }[] }>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    void getHaStatus().then(setStatus);
    return onHaStatus(setStatus);
  }, []);
  useEffect(() => {
    if (config && address === undefined) setAddress(config.address);
  }, [config, address]);
  // Opening the screen with everything saved: fetch the lists for the picker, quietly.
  useEffect(() => {
    if (!config?.address || !saved || tested) return;
    void testHomeAssistant(config.address)
      .then(setTested)
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.address, saved]);

  if (!config || saved === undefined || !who || !settings) return <ScreenWaiting title="Home Assistant" />;
  if (who.house && pageState(who) !== 'phone') return <InHouse house={who.house} saved={saved} />;
  // Another phone in the household syncs with Home Assistant (this one stopped, or never started).
  const elsewhere = who.inHousehold && !!who.device && !who.mine ? phoneLabel(who.name) : undefined;
  const savedOn = config.enabled && !elsewhere;
  // 0.9.5 (save): the switch as it'll be once saved.
  const on = staged<boolean>('ha-on') ?? savedOn;
  // 1.0.2: the lists (the first one, its tab and the others) as they'll be once saved.
  const listsShown: Lists = staged<Lists>('ha-lists') ?? { entity: staged<string>('ha-entity') ?? config.entity, tab: config.tab ?? '', more: config.more };
  const entityShown = listsShown.entity;
  const tabs = activeSections(settings) as Section[];
  const tabName = (id: string) => SECTION_NAMES[id as Section] ?? id;

  const typedToken = saved && !changing ? undefined : token.trim();
  const tidy = tidyAddress(address ?? '');
  const canTest = !!tidy && (saved || !!typedToken) && haAvailable();

  const test = async () => {
    setProblem(undefined);
    if (!tidy) return setProblem("That doesn't look like an address. Try something like http://homeassistant.local:8123.");
    if (typedToken !== undefined && typedToken && !cleanToken(typedToken))
      return setProblem("That doesn't look like a long-lived access token. Copy the whole token from Home Assistant and paste it in again.");
    setBusy('test');
    try {
      const got = await testHomeAssistant(tidy, typedToken ? cleanToken(typedToken) : undefined);
      setTested(got);
      if (typedToken) {
        await saveHaToken(cleanToken(typedToken)!, tidy);
        setToken('');
        setChanging(false);
      }
      const entity = got.lists.some((l) => l.id === config.entity) ? config.entity : (got.lists.find((l) => l.id === DEFAULT_LIST)?.id ?? got.lists[0]?.id ?? config.entity);
      await saveHaConfig({ address: tidy, entity });
      // 0.9.5 (save): Test connection saved the address and the list, so nothing's waiting for those.
      await stage('ha-address', tidy, async () => undefined, tidy);
      await stage('ha-entity', entity, async () => undefined, entity);
      setAddress(tidy);
      if (tooOld(got.version)) setProblem(`This is Home Assistant ${got.version}. The shopping list needs ${MIN_HA_VERSION} or newer: update Home Assistant first.`);
      else if (!got.lists.length)
        setProblem("Connected, but Home Assistant has no to-do lists. Add the Shopping list integration in Home Assistant (Settings → Devices & services), then test again.");
      else {
        nav.toast(`Connected to Home Assistant${got.version ? ` ${got.version}` : ''}`);
        // 1.0.2: it works, so it goes on by itself (not when another phone does it: that asks first, with Move it here).
        if (!savedOn && !elsewhere && !staged<boolean>('ha-on')) await toggle(true, true);
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
    }
  };

  /** The switch (held until Save), or `now` for "Move it here". */
  const toggle = async (turnOn: boolean, rightAway = false) => {
    setProblem(undefined);
    if (!rightAway) {
      if (!turnOn) return void (await stage('ha-on', false, () => saveHaConfig({ enabled: false }), savedOn));
      if (!config.address || !saved) return setProblem('Add the address and a token, then tap Test connection first.');
    } else if (!turnOn) return void (await saveHaConfig({ enabled: false }));
    if (!config.address || !saved) return setProblem('Add the address and a token, then tap Test connection first.');
    // One phone per household: moving it here stops it on the other phone.
    const now = await haPhone();
    if (now.inHousehold && now.device && !now.mine) {
      const label = phoneLabel(now.name);
      const ok = await confirmAction(`Home Assistant syncs through ${label}. Move it to this phone?`, {
        detail: `This phone takes over, and ${label} stops syncing with Home Assistant when it next syncs with the household. Your list stays the same on both.`,
        action: 'Move it here',
        danger: false,
      });
      if (!ok) return;
    }
    const go = async () => {
      await takeHomeAssistant();
      await syncNow();
    };
    if (rightAway) await go();
    else await stage('ha-on', true, go, savedOn);
  };

  const syncNow = async () => {
    setBusy('sync');
    try {
      // 0.9.12: what's waiting for Save counts too.
      if (!(await saveFirst())) return nav.toast("Couldn't save your changes, so it didn't sync");
      const s = await runHaSync({ manual: true });
      if (s.held) nav.toast("Home Assistant's list came back empty. Restock will look again in a minute");
      else if (!s.error) nav.toast('Your list is the same in Home Assistant');
    } finally {
      setBusy(undefined);
    }
  };

  const saveAddress = async () => {
    const t = tidyAddress(address ?? '');
    if (!t) return;
    setAddress(t);
    await stage('ha-address', t, () => saveHaConfig({ address: t }), config.address);
    // Not while a new token is being typed in: Test connection saves it for this address.
    if (saved && !changing) setProblem("The token only goes to the address it was saved for. Tap Change and paste it in again for this address.");
  };

  const remove = async () => {
    const ok = await confirmAction('Remove the token?', {
      detail:
        "Restock stops syncing with Home Assistant on this phone. Both lists stay as they are. To stop the token working altogether, delete it in Home Assistant too (your profile → Security).",
      action: 'Remove',
    });
    if (!ok) return;
    await removeHaToken();
    setTested(undefined);
    nav.toast('Token removed');
  };

  const savedLists: Lists = { entity: config.entity, tab: config.tab ?? '', more: config.more };
  /** 1.0.2: the first list, its tab and the others, saved together (so a list moved between them is never twice). */
  const setLists = async (next: Lists) => {
    await stage('ha-lists', next, () => saveHaConfig({ entity: next.entity, tab: next.tab || undefined, more: next.more }), savedLists);
  };
  const pickList = (entity: string) => setLists({ ...listsShown, entity, more: listsShown.more.filter((m) => m.entity !== entity) });
  const usedLists = new Set([listsShown.entity, ...listsShown.more.map((m) => m.entity)]);
  const usedTabs = new Set([listsShown.tab, ...listsShown.more.map((m) => m.tab)].filter(Boolean));
  const listName = (e: string) => tested?.lists.find((l) => l.id === e)?.name ?? e;

  const lists = tested?.lists.length ? tested.lists : [{ id: config.entity, name: config.entity }];

  return (
    <div className="screen">
      <TopBar title="Home Assistant" />

      {!haAvailable() && <NotHereBanner title="Home Assistant works in the Android app" />}

      <PageHero icon="home" tone="blue" lead="Home Assistant" sub="Your shopping list in Home Assistant, both ways.">
        <span className="small">Your Restock list and Home Assistant's list stay the same, both ways.{' '}<More title="How it works"><p>What you add, tick or take off in Restock shows on Home Assistant's list, and the other way round. Say "Okay Nabu, add milk to my
          shopping list" and milk is on your Restock list next time you open it.</p><p>If it's clearly one of your pantry items, it's added as that item. If not, it's added as "milk", with a <strong>Pick my milk</strong> button
          so you can say which one you mean.</p></More></span>
      </PageHero>

      {on && <NotServerWide />}

      {elsewhere ? (
        <div className="banner amber" role="status" style={{ gap: 8 }}>
          <strong>Home Assistant syncs through {elsewhere}</strong>
          <span style={{ fontSize: 13 }}>
            One phone in your household talks to Home Assistant, and your list still comes to this phone through your household's sync.
            {saved ? ' Your token stays saved here, so this phone can take over any time.' : ''}
          </span>
          <button className="btn small" style={{ alignSelf: 'flex-start' }} disabled={!haAvailable() || !!busy} onClick={() => void toggle(true, true)}>
            Move it here
          </button>
        </div>
      ) : (
        <div className="banner grey" role="note" style={{ gap: 6 }}>
          <strong>{who.inHousehold ? 'One phone in your household syncs with Home Assistant' : 'This phone syncs with Home Assistant'}</strong>
          <span style={{ fontSize: 13 }}>
            {who.inHousehold
              ? `${on ? "It's this one. " : ''}Turning it on on another phone asks to move it there, so nothing gets added twice. Your other phones get the changes through your household's sync. These settings are only for this phone.`
              : "If you set up a household later, it stays the one phone that does, and your other phones get the changes through your household's sync."}
          </span>
        </div>
      )}

      <div className="eyebrow">Connect</div>
      <div className="card flush">
        <label className="check">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Sync with Home Assistant
            </span>
            <span className="small">{on ? 'On for this phone' : elsewhere ? `Off here: ${elsewhere} does it` : 'Off'}</span>
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={on}
            disabled={!haAvailable() || !!busy}
            onChange={(e) => void toggle(e.target.checked)}
            aria-label="Sync with Home Assistant"
          />
        </label>
      </div>

      <div className="card">
        <label className="field">
          <span>Home Assistant's address</span>
          <input
            className="input"
            value={address ?? ''}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="http://homeassistant.local:8123"
            onChange={(e) => setAddress(e.target.value)}
            onBlur={() => void saveAddress()}
          />
        </label>
        <span className="small" style={{ marginTop: -4 }}>The address you open Home Assistant with.{' '}<More title="The address"><p>The one you open Home Assistant with. At home that can be http://homeassistant.local:8123 or its IP address (like http://192.168.1.50:8123).
          Away from home, use an https:// address, such as your Nabu Casa one (https://….ui.nabu.casa), or a Tailscale address. Restock only uses
          plain http:// at home or on Tailscale.</p></More></span>

        {saved && !changing ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <span className="title" style={{ fontSize: 15 }}>
                Access token
              </span>
              <span className="small">Saved</span>
            </span>
            <button className="btn small" onClick={() => setChanging(true)}>
              Change
            </button>
            <button className="btn small" onClick={() => void remove()}>
              Remove
            </button>
          </div>
        ) : (
          <>
            <label className="field">
              <span>Long-lived access token</span>
              <input
                className="input"
                type="password"
                value={token}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <span className="small" style={{ marginTop: -4 }}>A long-lived access token from your Home Assistant profile. It stays on this phone only.{' '}<More title="The token"><p>In Home Assistant, open your profile (your name, bottom left) → Security → Long-lived access tokens → Create token. Call it Restock,
              copy it and paste it here. It stays on this phone only, locked away, and is never synced, shown again or put in a backup.</p></More></span>
            {changing && (
              <button
                className="btn small"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => {
                  setChanging(false);
                  setToken('');
                }}
              >
                Keep the saved token
              </button>
            )}
          </>
        )}

        <button className="btn primary" disabled={!canTest || !!busy} onClick={() => void test()}>
          {busy === 'test' ? 'Testing…' : 'Test connection'}
        </button>
        {busy === 'test' && <LoadingBar seconds={6} />}
        {problem && (
          <div className="banner amber" role="alert">
            {problem}
          </div>
        )}
      </div>

      <div className="eyebrow">Which list</div>
      <div className="card flush">
        <label className="check">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Home Assistant's list
            </span>
            <span className="small">{tested ? 'Your groceries list in Restock goes here' : 'Test connection to see all your lists'}</span>
          </span>
          <select
            className="input"
            style={{ width: 'auto', maxWidth: '55%' }}
            value={entityShown}
            aria-label="Home Assistant's list"
            disabled={!tested}
            onChange={(e) => void pickList(e.target.value)}
          >
            {lists.map((l) => (
              <option key={l.id} value={l.id} disabled={l.id !== entityShown && usedLists.has(l.id)}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Goes with
            </span>
            <span className="small">
              {listsShown.tab
                ? `Only ${tabName(listsShown.tab)}'s list. Something new that matches nothing still goes on ${tabName(listsShown.tab)}, at the bottom.`
                : 'Sorted for you: something new goes to the tab it matches, and General when nothing does.'}
            </span>
          </span>
          <select
            className="input"
            style={{ width: 'auto', maxWidth: '55%' }}
            value={listsShown.tab}
            aria-label="Goes with"
            disabled={!tested}
            onChange={(e) => void setLists({ ...listsShown, tab: e.target.value, more: listsShown.more.filter((m) => m.tab !== e.target.value) })}
          >
            <option value="">Sorted for you</option>
            {tabs.map((t) => (
              <option key={t} value={t}>
                {tabName(t)} only
              </option>
            ))}
          </select>
        </label>
      </div>

      {tested && (
        <>
          <div className="eyebrow">More lists</div>
          <div className="card" style={{ gap: 10 }}>
            <span className="small">
              Most people only need the one list above. Use more if you keep separate lists in Home Assistant, like one for Bunnings: each goes with one of your tabs, and only that tab's list goes to it.
            </span>
            {listsShown.more.map((m, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  className="input"
                  style={{ flex: '1 1 140px', width: 'auto' }}
                  value={m.entity}
                  aria-label={`List ${i + 2}`}
                  onChange={(e) => void setLists({ ...listsShown, more: listsShown.more.map((x, k) => (k === i ? { ...x, entity: e.target.value } : x)) })}
                >
                  {[...tested.lists, ...(tested.lists.some((l) => l.id === m.entity) ? [] : [{ id: m.entity, name: m.entity }])].map((l) => (
                    <option key={l.id} value={l.id} disabled={l.id !== m.entity && usedLists.has(l.id)}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <span className="small">goes with</span>
                <select
                  className="input"
                  style={{ flex: '1 1 120px', width: 'auto' }}
                  value={m.tab}
                  aria-label={`${listName(m.entity)}'s tab`}
                  onChange={(e) => void setLists({ ...listsShown, more: listsShown.more.map((x, k) => (k === i ? { ...x, tab: e.target.value } : x)) })}
                >
                  {tabs.map((t) => (
                    <option key={t} value={t} disabled={t !== m.tab && usedTabs.has(t)}>
                      {tabName(t)}
                    </option>
                  ))}
                </select>
                <button className="btn small" onClick={() => void setLists({ ...listsShown, more: listsShown.more.filter((_, k) => k !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            {listsShown.more.length < HA_MORE_MAX && tested.lists.some((l) => !usedLists.has(l.id)) && tabs.some((t) => !usedTabs.has(t)) && (
              <button
                className="btn small"
                style={{ alignSelf: 'flex-start' }}
                onClick={() =>
                  void setLists({
                    ...listsShown,
                    // A made tab first (Pantry is usually the first list's).
                    more: [...listsShown.more, { entity: tested.lists.find((l) => !usedLists.has(l.id))!.id, tab: tabs.find((t) => t !== 'pantry' && !usedTabs.has(t)) ?? tabs.find((t) => !usedTabs.has(t))! }],
                  })
                }
              >
                Add another list
              </button>
            )}
          </div>
        </>
      )}

      {on && (
        <>
          <div className="eyebrow">Last synced</div>
          {status?.error ? (
            <div className="banner amber" role="alert" style={{ gap: 8 }}>
              <strong>{status.auth ? 'Home Assistant turned the token down' : "Couldn't sync with Home Assistant"}</strong>
              <span style={{ fontSize: 13 }}>{status.error}</span>
              {status.auth && <span style={{ fontSize: 13 }}>Restock has stopped trying by itself, so Home Assistant doesn't block this phone.</span>}
              <button className="btn small" style={{ alignSelf: 'flex-start' }} disabled={!!busy} onClick={() => void syncNow()}>
                {busy === 'sync' ? 'Trying…' : 'Try again'}
              </button>
            </div>
          ) : (
            <div className="card flush">
              <div className="check">
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <span className="title" style={{ fontSize: 15 }}>
                    {status?.okAt ? `Synced ${agoText(status.okAt)}` : 'Not synced yet'}
                  </span>
                  <span className="small">
                    {status?.held
                      ? "Home Assistant's list came back empty, so Restock left both lists as they are (Home Assistant may be starting up). It looks again in a minute; if it's still empty a couple of minutes later, the lines it shared come off Restock's list too."
                      : 'While Restock is open: when you open it, every minute, and just after the list changes. With Restock closed: about every 15 minutes.'}
                  </span>
                </span>
                <button className="btn small" disabled={!!busy} onClick={() => void syncNow()}>
                  {busy === 'sync' ? 'Syncing…' : 'Sync now'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <div className="eyebrow">Good to know</div>
      <div className="card" style={{ gap: 8 }}>
        {isIos() ? (
          <span className="small">Voice adds come in when you open Restock.{' '}<More title="When voice adds arrive"><p><strong>Voice adds come in when you open Restock.</strong> On an iPhone, Restock talks to Home Assistant every minute while it's open,
            and not while it's closed (iOS doesn't allow that). Something you add by voice is on your Restock list a moment after you open it.</p></More></span>
        ) : (
          <span className="small">Voice adds come in within about 15 minutes.{' '}<More title="When voice adds arrive"><p><strong>Voice adds come in within about 15 minutes.</strong> Restock talks to Home Assistant every minute while it's open, and about
            every 15 minutes in the background when it isn't (Android decides exactly when), so something you add by voice comes onto your Restock
            list, and your other phones, even with Restock closed.</p></More></span>
        )}
        <span className="small">Only the lists you pick go across.{' '}<More title="Which list"><p><strong>Sorted for you</strong> (the usual): your groceries and General lists go to Home Assistant's list, and something
          new on it goes to the tab it matches. <strong>A tab only</strong>, or <strong>more lists</strong>: each Home Assistant list is just that tab's list. Something new goes across
          while it's still to buy, and ticking off works both ways.</p></More></span>
        <span className="small">
          <strong>Needs Home Assistant {MIN_HA_VERSION} or newer</strong>, with a to-do list such as the Shopping list integration (it's{' '}
          {DEFAULT_LIST} unless you pick another).
        </span>
        <span className="small">Only your groceries list's lines and ticks go to Home Assistant, and nowhere else.</span>
      </div>
      <SaveBar />
    </div>
  );
}

