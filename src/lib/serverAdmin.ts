// 0.18.3: Server admin on an admin phone (Settings → Your data → Household sync → Restock server → Server admin): what the
// server's web page does, from the phone. The requests for a yes (sign-ins and risky changes on the
// web page), Data and how long it's kept, Activity, and Server settings: the household, the
// addresses, signing in, Home Assistant and updates. Every request and answer is sealed with the
// household's server key (RestockNative.serverAdmin), and the server checks this phone is an admin.
// Risky changes from here prove the passphrase, as the web page does, over this phone's own id.
import { RestockNative } from './sql/native';
import { syncInfo } from './sync';
import { b64u, derivePassphrase, loginKeyOf, loginProof, openBackupKey, random, sealBackupKey, unb64 } from '../server-mode/crypto';
import type { HaConfig, HouseSettings, Updates } from '../server-mode/api';

export type { HouseSettings };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const call = <T>(method: Method, path: string, body?: Record<string, unknown>) => RestockNative.serverAdmin({ method, path, ...(body ? { body } : {}) }) as Promise<T>;

/** A request for a yes, as the admin phone sees it. */
export interface Approval {
  id: string;
  what: string;
  /** "sign in", "delete data", … (what the browser wants to do). */
  words: string;
  /** Not sent to a 1.0.3 phone: it's typed in from the browser. */
  number?: string;
  browser: string;
  ip: string | null;
  asked: string;
  expires: string;
  /** 1.0.2: answered already (on this phone or another), and by whom. */
  done?: boolean;
  answer?: 'yes' | 'no';
  by?: string;
}

/** What /me says: the role, the server's version, and (an admin) the updates and how many requests wait. */
interface Me {
  device: string;
  role: 'admin' | 'user';
  label: string | null;
  server?: string;
  updates?: Updates;
  waiting?: number;
}

export const me = () => call<Me>('GET', '/me');
/**
 * 1.0.2: with the ones answered in the last minute (`done`), so a sheet still showing one closes and says who answered.
 * 1.0.3: `typed`: without the number, which the person types in from the browser.
 */
export const approvals = async () => (await call<{ approvals?: Approval[] }>('GET', '/approvals?recent=1&typed=1')).approvals ?? [];
/** 1.0.3: a yes carries the number typed in from the browser (the server checks it); No needs none. */
export const answer = (id: string, yes: boolean, number?: string) => call<{ ok: boolean }>('POST', `/approvals/${encodeURIComponent(id)}`, yes ? { yes, number: number ?? '' } : { yes });

export const settings = () => call<HouseSettings>('GET', '/settings');
export const putSettings = (s: Partial<HouseSettings> & Record<string, unknown>) => call<HouseSettings>('PUT', '/settings', s);
export const homeAssistant = () => call<HaConfig>('GET', '/homeassistant');
export const putHomeAssistant = (c: HaConfig & { token?: string }) => call<HaConfig>('PUT', '/homeassistant', c as Record<string, unknown>);

/**
 * The passphrase, proved without it leaving the phone: the server's salt and a one-off challenge,
 * the passphrase worked into the sign-in key (a few seconds), and a proof over the challenge and
 * this phone's id. Wrong: the server says "That isn't the current passphrase."
 */
export async function proveFor(passphrase: string): Promise<{ c: string; proof: string }> {
  const ch = await call<{ salt: string; c: string; user: string }>('GET', '/confirm/challenge');
  const info = await syncInfo();
  if (!info.device) throw new Error("This phone's id on the server isn't known yet. Sync, then try again.");
  const keys = await derivePassphrase(passphrase, unb64(ch.salt));
  const key = loginKeyOf(keys.auth);
  keys.auth.fill(0);
  keys.vault.fill(0);
  return { c: ch.c, proof: loginProof(key, ch.c, 'phone:' + info.device) };
}

/**
 * 0.18.4: a new passphrase, from the phone: the current one proved over this phone's id, and the new
 * one worked into its sign-in key here with a new salt. Neither leaves the phone. Every browser is
 * signed out. The phone backups' key (when they're on) is opened with the old one and sealed with the
 * new one in the same request, so the backups still open.
 */
export async function changePassphrase(current: string, next: string): Promise<void> {
  const ch = await call<{ salt: string; c: string }>('GET', '/confirm/challenge');
  const info = await syncInfo();
  if (!info.device) throw new Error("This phone's id on the server isn't known yet. Sync, then try again.");
  const old = await derivePassphrase(current, unb64(ch.salt));
  const proof = loginProof(loginKeyOf(old.auth), ch.c, 'phone:' + info.device);
  const salt = random(16);
  const fresh = await derivePassphrase(next, salt);
  try {
    const key = await call<{ sealed?: string }>('GET', '/backupkey');
    let backupSealed: string | undefined;
    if (key.sealed) {
      const priv = openBackupKey(old.vault, key.sealed);
      backupSealed = sealBackupKey(fresh.vault, priv);
      priv.fill(0);
    }
    await call('POST', '/passphrase', { c: ch.c, proof, salt: b64u(salt), auth: b64u(fresh.auth), ...(backupSealed ? { backupSealed } : {}) });
  } finally {
    for (const k of [old.auth, old.vault, fresh.auth, fresh.vault]) k.fill(0);
  }
}
