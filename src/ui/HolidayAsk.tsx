import { getKV, putKV } from '../lib/db';
import { HOLIDAY_NAMES, type Holiday } from '../lib/holiday';
import { Icon, Sheet } from './components';
import { useNav } from './nav';

// 1.0.0: the first time a phone opens on a holiday (any of them, and any added later), once the
// opening animation is done, it's asked: holiday animations are on; keep them, or change them?
// Change opens Settings → Make it yours → Animations, with the switch for all of them and one for
// each. Either answer is the last time it's asked on this phone (kv `holidayAsked`, this phone's own).

export const HOLIDAY_ASKED = 'holidayAsked';

/** Has this phone been asked yet? */
export async function holidayAsked(): Promise<boolean> {
  return !!(await getKV<string>(HOLIDAY_ASKED).catch(() => undefined));
}

export function HolidayAsk({ holiday, onClose }: { holiday: Holiday; onClose: () => void }) {
  const nav = useNav();
  const done = async (change: boolean) => {
    await putKV(HOLIDAY_ASKED, new Date().toISOString()).catch(() => undefined);
    onClose();
    if (change) nav.push({ name: 'settings', page: 'animations' });
  };
  return (
    <Sheet title="Holiday animations are on" onClose={() => void done(false)}>
      <p style={{ marginTop: 0 }}>
        Restock dresses up for the next national holiday: it&rsquo;s {HOLIDAY_NAMES[holiday]} now. Each one has an animation when Restock opens and, on the usual look, its own colours. Would you like to change this?
      </p>
      <p className="small">You can turn them all off, or only some, any time in Settings → Make it yours → Animations.</p>
      <button className="btn primary block" onClick={() => void done(false)}>
        No, I&rsquo;m happy
      </button>
      <button className="btn block" onClick={() => void done(true)}>
        <Icon name="sliders" size={18} /> Change
      </button>
    </Sheet>
  );
}
