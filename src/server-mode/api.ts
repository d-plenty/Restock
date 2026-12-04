// Server mode: the Restock server's API, as a signed-in browser uses it (docs/server-protocol.md).
//
// - v2 (a 0.9.3 server, or a 0.9.4 server still in `v2` mode): the session is an HttpOnly cookie
//   the browser sends by itself; nothing here keeps a token.
// - v3 (0.9.4, the server is the household's owner): every request carries
//   `Authorization: RestockWeb3 s=, t=, n=, m=` (an HMAC with the session's own key, so no cookie
//   and no CSRF), answers with household data come sealed with that key (RSF1,
//   `application/x-restock-sealed`), and request bodies with secrets go sealed the same way.

import { openRsf1, sealRsf1, webAuthorization } from './crypto';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 0.9.5: the rest of a refusal's answer (a 429's retryAfter and next, say). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Where the API lives: the page's own server (the app is served from it). */
let base = '';

export const SEALED = 'application/x-restock-sealed';

/** The v3 session this tab signs its requests with (undefined: v2, or signed out). */
interface V3Auth {
  session: string;
  key: Uint8Array;
}
let v3: V3Auth | undefined;
/** The server's clock minus ours, learnt from a `clock` refusal (as the phones do). */
let skew = 0;
export function setV3Auth(a: { session: string; key: Uint8Array } | undefined): void {
  v3 = a;
}

/** What the server said about itself (GET /api/v3/health; a 0.9.3 server has no such path). */
interface ServerInfo {
  /** 2: a 0.9.3 server, or a 0.9.4 one in v2 mode for browsers; 3: a house. */
  api: 2 | 3;
  /** 0.9.4 servers: 'new' (not set up), 'v2' (a 0.9.3 household on it, no longer served from 0.15.0), 'v3', 'released'. */
  mode?: 'new' | 'v2' | 'v3' | 'released' | string;
  version?: string;
  house?: string;
}
let info: ServerInfo | undefined;
export const serverInfo = () => info;
/** Is this a house (a v3 server, set up or not)? Then sign-in, files and the server's pages are v3. */
export const isV3 = () => !!info && info.api === 3 && info.mode !== 'v2';
export const setServerInfo = (i: ServerInfo | undefined) => (info = i);

function words(status: number, code: string): string {
  if (status === 429) return 'Too many tries. Wait 15 minutes and try again.';
  if (status === 401 && code === 'wrong') return "That user name or passphrase isn't right.";
  if (status === 401) return 'Signed out. Sign in again.';
  if (status === 403) return "This browser isn't allowed to do that.";
  if (status === 413) return 'That file is too big for the server.';
  if (status === 507) return 'The server is full.';
  return `The server answered ${status}${code ? ` (${code})` : ''}.`;
}

const enc = new TextEncoder();

interface CallOpts {
  /** v3: seal the JSON body with the session key. */
  seal?: boolean;
  /** Don't treat a 401 as "signed out" (a wrong passphrase on sign-in, say). */
  quiet401?: boolean;
}

/** The request target exactly as sent (what the MAC covers). */
const targetOf = (path: string) => {
  if (!base) return path;
  const u = new URL(base + path, typeof location !== 'undefined' ? location.href : 'http://x/');
  return u.pathname + u.search;
};

/** 0.18.3: a request for a yes on an admin phone (approve.mjs on the server). */
export interface ApproveView {
  id: string;
  what: string;
  number: string;
  phones: string[];
  expires?: string;
  expiresIn: number;
  status: 'waiting' | 'yes' | 'no' | 'expired' | string;
  /** 1.0.2: who answered (a phone's name, or the recovery key). */
  by?: string;
}
let askYes: ((a: ApproveView) => Promise<boolean>) | undefined;
/**
 * 0.18.3: who shows "Say yes on an admin phone" (the page's PhoneYes). A risky change the server
 * answers with 403 'approve' waits for it, then goes again with `approved` in place of the passphrase,
 * so every risky change on the page gets the second step without each one doing it.
 */
export const whenYesNeeded = (fn: ((a: ApproveView) => Promise<boolean>) | undefined) => (askYes = fn);

async function call(method: string, path: string, body?: unknown, raw?: Uint8Array, extra?: Record<string, string>, opts: CallOpts = {}, retried = false, yesDone = false): Promise<Response> {
  let bytes: Uint8Array | undefined = raw;
  let type: string | undefined = raw ? 'application/octet-stream' : undefined;
  if (!raw && body !== undefined) {
    if (opts.seal) {
      if (!v3) throw new ApiError(401, 'signed-out', 'Signed out. Sign in again.');
      bytes = sealRsf1(v3.key, body);
      type = SEALED;
    } else {
      bytes = enc.encode(JSON.stringify(body));
      type = 'application/json';
    }
  }
  const headers: Record<string, string> = { ...(type ? { 'Content-Type': type } : {}), ...extra };
  if (v3 && path.startsWith('/api/v3/')) headers.Authorization = webAuthorization(v3.session, v3.key, method, targetOf(path), bytes ?? null, Date.now() + skew);
  let r: Response;
  try {
    r = await fetch(base + path, { method, cache: 'no-store', credentials: 'same-origin', headers, body: bytes as BodyInit | undefined });
  } catch {
    throw new ApiError(0, 'offline', "Can't reach your Restock server. Check you're on the same network, or its away address.");
  }
  if (!r.ok) {
    const j = (await r
      .clone()
      .json()
      .catch(() => ({}))) as { error?: string; message?: string; retryAfter?: unknown; next?: unknown };
    const code = typeof j.error === 'string' ? j.error : '';
    // This computer's clock is out: once more with the server's (the MAC covers the time).
    if (r.status === 401 && code === 'clock' && !retried) {
      const t = Number(r.headers.get('X-Restock-Time'));
      if (Number.isFinite(t) && t > 0) {
        skew = t - Date.now();
        return call(method, path, body, raw, extra, opts, true, yesDone);
      }
    }
    // 0.18.3: a yes on an admin phone first, then the same change again with it.
    const approve = (j as { approve?: ApproveView }).approve;
    if (r.status === 403 && code === 'approve' && approve && askYes && !yesDone && body && typeof body === 'object' && !Array.isArray(body)) {
      if (!(await askYes(approve))) throw new ApiError(403, 'approve-cancelled', 'Nothing changed: no admin phone said yes.');
      const next: Record<string, unknown> = { ...(body as Record<string, unknown>), approved: approve.id };
      delete next.confirm;
      delete next.c;
      delete next.proof;
      return call(method, path, next, raw, extra, opts, retried, true);
    }
    if (r.status === 401 && !opts.quiet401) onSignedOut?.();
    // 0.18.3: the whole refusal (an approve request, a minimum version, …), not only retryAfter and next.
    const { error: _e, message: _m, ...more } = j as Record<string, unknown>;
    void _e;
    void _m;
    throw new ApiError(r.status, code, typeof j.message === 'string' ? j.message : words(r.status, code), Object.keys(more).length ? more : undefined);
  }
  return r;
}

let onSignedOut: (() => void) | undefined;
/** Called when the server says the session is gone (expired, or signed out everywhere). */
export const whenSignedOut = (fn: () => void) => (onSignedOut = fn);

const json = async <T>(r: Promise<Response>): Promise<T> => (await (await r).json().catch(() => ({}))) as T;

/** A v3 answer: sealed with the session key, or plain JSON (answers without household data). */
async function answer<T>(r: Promise<Response>): Promise<T> {
  const res = await r;
  if ((res.headers.get('Content-Type') ?? '').includes(SEALED)) {
    if (!v3) throw new ApiError(401, 'signed-out', 'Signed out. Sign in again.');
    try {
      return openRsf1<T>(v3.key, new Uint8Array(await res.arrayBuffer()));
    } catch {
      throw new ApiError(0, 'sealed', "The server's answer didn't open with this browser's key. Sign in again.");
    }
  }
  return (await res.json().catch(() => ({}))) as T;
}

/** An array that's either the answer itself or one field of it. */
const listOf = <T>(v: unknown, field: string): T[] => (Array.isArray(v) ? (v as T[]) : v && typeof v === 'object' && Array.isArray((v as Record<string, unknown>)[field]) ? ((v as Record<string, unknown>)[field] as T[]) : []);

interface FileInfo {
  name: string;
  size: number;
  modified?: string;
  version?: string;
  by?: string;
}

export interface Activity {
  at: string;
  who?: string;
  by?: string;
  device?: string;
  what: string;
  file?: string;
  size?: number;
  ip?: string;
  /** v3 (srv_log): 'activity' or a log's kind ('merge', 'ha', 'error', …). */
  kind?: string;
  detail?: string | Record<string, unknown>;
}

/**
 * What the server is: GET /api/v3/health (0.9.4). A 0.9.3 server answers 404 there, and is a v2
 * server for everything. Kept for the rest of the page (isV3, serverInfo).
 */
export async function probeServer(): Promise<ServerInfo> {
  try {
    const h = await json<{ ok?: boolean; version?: string; api?: number; mode?: string; house?: string }>(call('GET', '/api/v3/health', undefined, undefined, undefined, { quiet401: true }));
    info = { api: h.api === 3 ? 3 : 2, mode: h.mode, version: h.version, house: h.house };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 405 || e.status === 410)) info = { api: 2 };
    else throw e;
  }
  return info;
}

// ---------- v3 (0.9.4): a house ----------

/** What the login (and setup, and GET /api/v3/session) answer's `sealed` opens to. */
export interface SessionGift {
  keys?: Record<string, string>;
  keyv?: number;
  webId?: string;
  household?: { name?: string; owner_pub?: string } | null;
  user?: string;
  kind?: 'passphrase' | 'phone' | string;
  expires?: string | number;
  mode?: string;
}

export type PhoneStatus = 'active' | 'removed' | 'left' | string;

export interface Shares {
  tabs?: string[];
  receipts?: boolean;
  cards?: boolean;
}

export interface Phone {
  device: string;
  /** The name the admin gave it on the server ("Sister's phone"). */
  label?: string;
  /** The name the phone calls itself. */
  name?: string;
  status?: PhoneStatus;
  statusAt?: string;
  added?: string;
  lastSeen?: string;
  version?: string;
  shares?: Shares | null;
  /** 2: still on its v2 key (Restock 0.9.3, or not upgraded yet). */
  api?: number;
  /** 0.18.0: an admin adds, removes and changes the phones (the server says 'user' for the rest). */
  role?: 'admin' | 'user';
  /** 0.18.0: the phone that asked (an admin phone's own list). */
  me?: boolean;
  /** 0.18.4: its latest backup on the server (null: it hasn't kept one). */
  backup?: { at: string | null; size: number } | null;
}

export interface Browser {
  id: string;
  kind?: 'passphrase' | 'phone' | string;
  label?: string;
  created?: string;
  lastUsed?: string;
  expires?: string | number;
  current?: boolean;
}

export interface HouseSettings {
  name?: string;
  /** 3, 6, 9, 12, or null for Until I delete. */
  keepMonths?: number | null;
  // 0.18.3: the rest of Server settings (GET answers all of them; PUT takes any of the changeable ones).
  home?: string | null;
  away?: string | null;
  /** Set where the server runs (RESTOCK_HOME_URL / RESTOCK_AWAY_URL): not changeable here. */
  homeFixed?: boolean;
  awayFixed?: boolean;
  addrSet?: boolean;
  timeZone?: string | null;
  timeZoneSet?: boolean;
  minApp?: string;
  lowestApp?: string;
  version?: string;
  /** Sign out after: 1, 24, 168 or 720 hours of not being used. */
  sessionHours?: number;
  user?: string | null;
  updates?: Updates;
  updateCheck?: boolean;
  inDocker?: boolean;
  /** The admin phones that can say yes (on 0.18.3 or newer). */
  approvers?: string[];
  recoverySaved?: boolean;
  /** Sign in by scanning with a phone (on unless turned off). */
  qrSignIn?: boolean;
  /** 1.0.2: when signing in with the passphrase needs a yes on an admin phone. */
  signInYes?: 'off' | 'away' | 'everywhere';
  /**
   * 0.20.1: Extra shops and tabs for the household (custom tabs, and every shop besides Coles,
   * Woolworths and Aldi): on, every phone joined to the server has them on and can't turn them off.
   * `betaInUse`: the household uses one, so it's on and can't be turned off here. Servers before
   * 0.20.1 answer neither.
   */
  beta?: boolean;
  betaInUse?: boolean;
}

export interface Updates {
  on: boolean;
  version: string;
  latest: string | null;
  newer: boolean;
  checked: string | null;
  url: string | null;
}

export interface HaConfig {
  address?: string;
  entity?: string;
  /** 1.0.2: the first list's tab (none: Restock sorts what's new on it). null in a PUT: back to sorted. */
  tab?: string | null;
  /** 1.0.2: other Home Assistant lists, each paired with a tab. */
  more?: { entity: string; tab: string }[];
  /** 1.0.2: the household's tabs (Pantry and each made tab that's on), for "Goes with". */
  tabs?: { id: string; name: string }[];
  enabled?: boolean;
  /** Is a token saved? (The token itself is never sent back.) */
  hasToken?: boolean;
  lastAt?: string;
  lastError?: string;
  /** Home Assistant still runs on a phone (0.9.3), so the server waits: its id and name. */
  phone?: string;
  phoneName?: string;
  phoneApi?: number | null;
  /** The admin ticked "It's off on <phone>": that phone's id. */
  offOn?: string | null;
  /** Why the server isn't running it now (off, no token, a 0.9.3 phone still runs it), or null. */
  blocked?: string | null;
}

interface HistoryRow {
  product_id?: string;
  productId?: string;
  date: string;
  price: number;
  was_price?: number | null;
  wasPrice?: number | null;
  is_special?: number | boolean;
  isSpecial?: boolean;
  member_only?: number | boolean;
  memberOnly?: boolean;
  promo?: string | null;
}

/**
 * 0.9.4: the passphrase again, for the dangerous admin actions (the recovery key, the backup,
 * deleting data, Remove a phone): HMAC(loginKey, "restock-login-v3\n" + c + "\n" + session id)
 * over a fresh challenge `c` (session.ts confirmPassphrase).
 */
export interface Confirm {
  c: string;
  proof: string;
}

const v3get = <T>(path: string) => answer<T>(call('GET', path));
const v3send = <T>(method: string, path: string, body?: unknown, seal = false) => answer<T>(call(method, path, body ?? {}, undefined, undefined, { seal }));
const enc3 = encodeURIComponent;
/** 0.9.5: for the Data tab's calls (ui/houseData.ts): a sealed-answer GET, and a send (sealed body when `seal`). */
export const v3Get = v3get;
export const v3Send = v3send;

export const api3 = {
  challenge: (user: string) => json<{ salt: string; c: string; kex: string; setup?: boolean }>(call('GET', `/api/v3/login/challenge?user=${enc3(user)}`)),
  login: (body: { user: string; c: string; epub: string; proof: string }) =>
    json<{ session: string; expires?: string | number; sealed?: string; approve?: ApproveView }>(call('POST', '/api/v3/login', body, undefined, undefined, { quiet401: true })),
  logout: (everywhere = false) => call('POST', '/api/v3/logout', everywhere ? { everywhere: true } : {}),
  /** This session's keys again (after a rekey, or setting up the house). Null when the server has no such path. */
  session: async (): Promise<SessionGift | null> => {
    try {
      return await v3get<SessionGift>('/api/v3/session');
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) return null;
      throw e;
    }
  },
  setup: (name: string) => v3send<SessionGift & { ok?: boolean }>('POST', '/api/v3/setup', { name }),
  qrStart: (epub: string) => json<{ id: string; kex: string; expires?: string | number }>(call('POST', '/api/v3/qrlogin', { epub })),
  /** 0.18.3: a sign-in or risky change waiting for a yes on an admin phone. */
  approveStatus: (id: string) => json<ApproveView & { sealed?: string }>(call('GET', `/api/v3/approve/${enc3(id)}`)),
  approveByRecovery: (id: string, recovery: string) => json<ApproveView>(call('POST', `/api/v3/approve/${enc3(id)}`, { recovery }, undefined, undefined, { seal: true })),
  /** 1.0.2: Test: a yes asked of the admin phones, changing nothing. */
  approveTest: () => v3send<{ approve: ApproveView }>('POST', '/api/v3/approve/test', {}),
  approveCancel: (id: string) => call('DELETE', `/api/v3/approve/${enc3(id)}`).then(() => undefined),
  recoverySaved: () => v3send<{ saved: boolean }>('POST', '/api/v3/recovery', { saved: true }),
  userName: (user: string, confirm: Confirm) => v3send<{ user: string }>('POST', '/api/v3/username', { user, confirm }),
  serverLog: () => v3get<{ text: string; lines: number }>('/api/v3/server/log'),
  restart: () => v3send<{ ok: boolean }>('POST', '/api/v3/server/restart', {}),
  updates: () => v3get<Updates>('/api/v3/server/updates'),
  qrPoll: (id: string) => json<{ pending?: boolean; status?: string; session?: string; expires?: string | number; sealed?: string }>(call('GET', `/api/v3/qrlogin/${enc3(id)}`)),

  phones: async () => listOf<Phone>(await v3get<unknown>('/api/v3/phones'), 'phones'),
  /** `replaces`: 0.18.4, a lost phone the new one takes the place of. */
  addPhone: (label: string, admin = false, replaces?: string) =>
    v3send<{ code: string; expires?: string | number; expiresIn?: number; role?: 'admin' | 'user' }>('POST', '/api/v3/phones', { label, ...(admin && !replaces ? { admin: true } : {}), ...(replaces ? { replaces } : {}) }),
  /** 0.18.4: the phone backups' key (its private half sealed with the passphrase), or {} while they're off. */
  backupKey: () => v3get<{ pub?: string; at?: string; sealed?: string }>('/api/v3/backupkey'),
  putBackupKey: (k: { pub: string; sealed: string }, confirm: Confirm) => v3send<{ pub: string; at: string }>('PUT', '/api/v3/backupkey', { ...k, confirm }),
  /** 0.18.4: a phone's backup: the passphrase again (and a yes on an admin phone), then its bytes, once. */
  phoneBackup: async (device: string, confirm: Confirm): Promise<{ bytes: Uint8Array; sealedKey: string }> => {
    const t = await v3send<{ token: string; key: { sealed: string } | null }>('POST', `/api/v3/phone-backup/${enc3(device)}`, { confirm });
    if (!t.key?.sealed) throw new Error("Phone backups aren't on for this server.");
    const r = await call('GET', `/api/v3/phone-backup/${enc3(device)}?t=${enc3(t.token)}`);
    return { bytes: new Uint8Array(await r.arrayBuffer()), sealedKey: t.key.sealed };
  },
  renamePhone: (device: string, label: string) => v3send<unknown>('PATCH', `/api/v3/phones/${enc3(device)}`, { label }),
  /** 0.18.0: Make admin / Make user (the passphrase sign-in). */
  setRole: (device: string, role: 'admin' | 'user') => v3send<unknown>('PATCH', `/api/v3/phones/${enc3(device)}`, { role }),
  /** Remove needs the passphrase again (`confirm`, session.ts confirmPassphrase). */
  removePhone: (device: string, confirm: Confirm) => answer<unknown>(call('DELETE', `/api/v3/phones/${enc3(device)}`, { confirm })),
  browsers: async () => listOf<Browser>(await v3get<unknown>('/api/v3/browsers'), 'browsers'),
  endBrowser: (id: string) => answer<unknown>(call('DELETE', `/api/v3/browsers/${enc3(id)}`)),

  settings: () => v3get<HouseSettings>('/api/v3/settings'),
  /** Keeping less (data is deleted) needs the passphrase again: `confirm`. */
  /** 0.19.0: do these addresses answer, and as this server? Asked of the server (the page may only talk to its own address). */
  testAddresses: (a: { home?: string; away?: string }) => v3send<{ home?: boolean; away?: boolean }>('POST', '/api/v3/addresses/test', a),
  putSettings: (s: HouseSettings, confirm?: Confirm) => v3send<HouseSettings>('PUT', '/api/v3/settings', confirm ? { ...s, confirm } : s),
  prune: (before: string, confirm: Confirm) => v3send<{ prices?: number; receipts?: number }>('POST', '/api/v3/prune', { before, confirm }),
  passphrase: (body: { c: string; proof: string; salt: string; auth: string; backupSealed?: string }) => v3send<SessionGift & { session?: string; sealed?: string }>('POST', '/api/v3/passphrase', body, true),
  /** The recovery key: only with the passphrase again (`confirm`). */
  recovery: (confirm: Confirm) => v3send<{ recovery?: string; key?: string; saved?: boolean }>('POST', '/api/v3/recovery', { confirm }),
  /** The encrypted backup: its bytes and the name the server gave it (the sign-in passphrase again: `confirm`). */
  backup: async (passphrase: string, confirm: Confirm): Promise<{ bytes: Uint8Array; name?: string }> => {
    const r = await call('POST', '/api/v3/backup', { passphrase, confirm }, undefined, undefined, { seal: true });
    const cd = r.headers.get('Content-Disposition') ?? '';
    const name = /filename="?([^";]+)"?/i.exec(cd)?.[1];
    return { bytes: new Uint8Array(await r.arrayBuffer()), name };
  },
  activity: async (limit = 200) => listOf<Activity>(await v3get<unknown>(`/api/v3/activity?limit=${limit}`), 'activity'),
  logs: async (limit = 200) => listOf<Activity>(await v3get<unknown>(`/api/v3/logs?limit=${limit}`), 'logs'),
  homeAssistant: () => v3get<HaConfig>('/api/v3/homeassistant'),
  /** Sealed: it may carry the token. */
  putHomeAssistant: (c: HaConfig & { token?: string }) => v3send<HaConfig>('PUT', '/api/v3/homeassistant', c, true),
  testHomeAssistant: (c?: HaConfig & { token?: string }) =>
    v3send<{ ok?: boolean; message?: string; lists?: { entity: string; name?: string }[] }>('POST', '/api/v3/homeassistant/test', c ?? {}, true),
  syncHomeAssistant: () => v3send<{ ok?: boolean; message?: string }>('POST', '/api/v3/homeassistant/sync', {}),
  history: async (product: string, from: string) => listOf<HistoryRow>(await v3get<unknown>(`/api/v3/history?product=${enc3(product)}&from=${enc3(from)}`), 'prices'),
  /** Per month (oldest first, every month in the window): receipt totals per tab, receipts, products with a price, specials seen. */
  stats: (months = 12) =>
    v3get<{ months?: { month: string; receipts?: Record<string, number>; receiptCount?: number; productsTracked?: number; specialsSeen?: number }[] }>(`/api/v3/stats?months=${months}`),

  files: async () => listOf<FileInfo>(await answer<unknown>(call('GET', '/api/v3/files')), 'files'),
  read: async (name: string): Promise<Uint8Array | null> => {
    try {
      return new Uint8Array(await (await call('GET', `/api/v3/files/${name}`)).arrayBuffer());
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  write: (name: string, bytes: Uint8Array, ifMatch?: string) =>
    answer<{ name?: string; size?: number; version?: string }>(call('PUT', `/api/v3/files/${name}`, undefined, bytes, ifMatch ? { 'If-Match': `"${ifMatch}"` } : undefined)),
};

