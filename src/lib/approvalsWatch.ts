// 0.18.3: "Is this you?" on an admin phone. While Restock is open (and in the front) on an admin
// phone, it asks the server every 10 seconds whether a browser is waiting for a yes: signing in to
// the server's page with the passphrase, or a risky change there. Each one shows as a sheet
// (ApprovalSheet.tsx) with the number the browser shows, which browser, from where, and Yes or No.
// A phone can't be woken for it (iPhones don't let apps check in the background, Android only every
// 15 minutes), so the server's page says to open Restock on the phone.
import { useSyncExternalStore } from 'react';
import { approvals, me, type Approval } from './serverAdmin';
import { syncInfo } from './sync';
import { getKV, putKV } from './db';

/** 1.0.3: how often an admin phone looks while Restock is open: 5, 10 or 15 seconds (this phone's own; 10 to start with). */
export const APPROVAL_EVERY = [5, 10, 15] as const;
export type ApprovalEvery = (typeof APPROVAL_EVERY)[number];
const EVERY_KEY = 'approvalEvery';
let everyMs = 10_000;
export async function getApprovalEvery(): Promise<ApprovalEvery> {
  const v = await getKV<number>(EVERY_KEY).catch(() => undefined);
  const s = (APPROVAL_EVERY as readonly number[]).includes(v ?? 0) ? (v as ApprovalEvery) : 10;
  everyMs = s * 1000;
  return s;
}
export async function setApprovalEvery(s: ApprovalEvery): Promise<void> {
  everyMs = s * 1000;
  await putKV(EVERY_KEY, s);
}
/** 1.0.2: while a request shows, looks more often, so it closes soon after another phone answers. */
const SHOWING_MS = 3_000;
let waiting: Approval[] = [];
const answered = new Set<string>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

/** Server 0.18.3 or newer: it has requests for a yes. */
const knowsApprovals = (v?: string) => {
  const [a, b, c] = String(v ?? '')
    .split('.')
    .map((x) => Number.parseInt(x, 10) || 0);
  return a > 0 || b > 18 || (b === 18 && c >= 3);
};

let admin: boolean | undefined;
let checkedRoleAt = 0;
async function isAdminHere(): Promise<boolean> {
  // The role is asked again every 5 minutes (it can change on the web page).
  if (admin !== undefined && Date.now() - checkedRoleAt < 5 * 60_000) return admin;
  const info = await syncInfo();
  if (!info.server || info.serverApi !== 3) return (admin = false);
  try {
    const m = await me();
    admin = m.role === 'admin' && knowsApprovals(m.server);
  } catch {
    admin = false;
  }
  checkedRoleAt = Date.now();
  return admin;
}

/** Looks once now. Exported for Server admin (it looks when it opens) and the tests. */
export async function lookForApprovals(): Promise<Approval[]> {
  if (!(await isAdminHere())) {
    if (waiting.length) {
      waiting = [];
      tell();
    }
    return [];
  }
  const all = await approvals().catch(() => waiting);
  // 1.0.2: one this phone was showing, answered on another phone: it closes, saying who answered.
  for (const d of all) {
    if (!d.done || answered.has(d.id) || !waiting.some((w) => w.id === d.id)) continue;
    answered.add(d.id);
    onOther?.(`${d.by ?? 'Another admin phone'} said ${d.answer === 'no' ? 'no' : 'yes'} to that already`);
  }
  const list = all.filter((a) => !a.done && !answered.has(a.id) && Date.parse(a.expires) > Date.now());
  if (list.map((a) => a.id).join() !== waiting.map((a) => a.id).join()) {
    waiting = list;
    if (list.length) onFirst?.();
    tell();
  }
  return list;
}

/** Done with one (answered, or dismissed): it's not shown again. */
export function doneWith(id: string): void {
  answered.add(id);
  waiting = waiting.filter((a) => a.id !== id);
  tell();
}

let timer: ReturnType<typeof setInterval> | undefined;
let onFirst: (() => void) | undefined;
let onOther: ((words: string) => void) | undefined;
/** 1.0.2: told when a request this phone showed was answered on another phone (the app shows a toast). */
export function whenAnsweredElsewhere(fn: ((words: string) => void) | undefined): void {
  onOther = fn;
}
/**
 * Starts looking while Restock is in the front; stops in the background. Called once at start.
 * `found`: the first time one is waiting (the app loads the sheet then, not before).
 */
export function watchApprovals(found?: () => void): void {
  onFirst = found;
  if (typeof document === 'undefined' || timer) return;
  const tick = () => {
    if (document.visibilityState === 'visible') void lookForApprovals().catch(() => undefined);
  };
  // 1.0.2: every 10 seconds, and every 3 while one shows. 1.0.3: every 5, 10 or 15 (Server admin).
  void getApprovalEvery().catch(() => undefined);
  let last = 0;
  timer = setInterval(() => {
    if (Date.now() - last >= (waiting.length ? SHOWING_MS : everyMs) - 500) {
      last = Date.now();
      tick();
    }
  }, 1_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkedRoleAt = 0;
      tick();
    }
  });
  tick();
}

export function useApprovals(): Approval[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => waiting,
    () => waiting,
  );
}
