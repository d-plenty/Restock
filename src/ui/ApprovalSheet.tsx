// 0.18.3: "Is this you?" on an admin phone: a browser wants to sign in to the server's page with
// the passphrase, or make a risky change there, and waits for a yes (lib/approvalsWatch.ts). It
// shows which browser and from where. 1.0.3: the number the browser shows is typed in here (the
// phone isn't told it), and Yes sends it; the server checks it. No blocks it (a sign-in that's said
// no to is signed out). Shows over whatever screen is open.
import { useEffect, useRef, useState } from 'react';
import { answer, type Approval } from '../lib/serverAdmin';
import { doneWith, useApprovals, whenAnsweredElsewhere } from '../lib/approvalsWatch';
import { useNav } from './nav';
import { Sheet } from './components';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ApprovalSheet() {
  const list = useApprovals();
  const nav = useNav();
  // 1.0.2: closed because another admin phone answered it: say so.
  useEffect(() => {
    whenAnsweredElsewhere((words) => nav.toast(words));
    return () => whenAnsweredElsewhere(undefined);
  }, [nav]);
  const a = list[0];
  if (!a) return null;
  // Keyed by the request, so a new one starts with empty boxes and no old error.
  return <Ask key={a.id} a={a} />;
}

function Ask({ a }: { a: Approval }) {
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // 1.0.3: the number the browser shows, typed in here (two boxes, one digit each).
  const [digits, setDigits] = useState(['', '']);
  const boxes = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const typed = digits.join('');
  const go = async (yes: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      await answer(a.id, yes, yes ? typed : undefined);
      doneWith(a.id);
      if (yes) nav.toast("That's it: the browser carries on");
    } catch (e) {
      const msg = errText(e);
      // 1.0.2: another admin phone answered first: that one counts, so this closes and says so.
      if (/already answered/i.test(msg)) {
        doneWith(a.id);
        nav.toast(msg);
        return;
      }
      // 1.0.3: a wrong number: try again (the server blocks it after three).
      setError(msg);
      if (/not the number/i.test(msg)) {
        setDigits(['', '']);
        boxes[0].current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };
  const type = (i: number, v: string) => {
    const d = v.replace(/\D/g, '');
    // Pasted or typed both at once ("42"): both boxes.
    if (d.length >= 2) {
      setDigits([d[0], d[1]]);
      boxes[1].current?.focus();
      return;
    }
    const next = [...digits];
    next[i] = d;
    setDigits(next);
    if (d && i === 0) boxes[1].current?.focus();
  };
  const when = new Date(a.asked).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  return (
    <Sheet title="Is this you?" onClose={() => doneWith(a.id)}>
      <form
        className="card"
        style={{ gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.length === 2 && !busy) void go(true);
        }}
      >
        <span style={{ fontSize: 16 }}>
          A browser wants to <strong>{a.words}</strong> on your Restock server{a.what === 'sign-in' ? ' with the passphrase' : ''}.
        </span>
        <span className="small">
          {a.browser}
          {a.ip ? ` · ${a.ip}` : ''} · {when}
        </span>
        <label htmlFor="approve-d0">Type the number the browser shows</label>
        <div className="approve-digits approve-type">
          {digits.map((d, i) => (
            <input
              key={i}
              id={`approve-d${i}`}
              ref={boxes[i]}
              value={d}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={i === 0 ? 2 : 1}
              aria-label={i === 0 ? 'First digit' : 'Second digit'}
              autoFocus={i === 0}
              disabled={busy}
              onChange={(e) => type(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !d && i === 1) boxes[0].current?.focus();
              }}
            />
          ))}
        </div>
        {error && (
          <div className="banner amber" role="alert">
            {error}
          </div>
        )}
        <button className="btn primary block" type="submit" disabled={busy || typed.length !== 2}>
          Yes, it's me
        </button>
        <button className="btn block" type="button" disabled={busy} onClick={() => void go(false)}>
          No, block it
        </button>
        <span className="small">If you didn't just do this on a computer, say no and change the passphrase on the server's page.</span>
      </form>
    </Sheet>
  );
}
