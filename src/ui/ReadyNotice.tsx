// 0.20.1: once after updating, when the "what's new" box has been read or put away: Restock is
// getting ready for 1.0. It says where updates come from now (the APK no longer updates itself:
// F-Droid, Obtainium or GitHub, with buttons that open them), and whether Extra shops and tabs is
// on or off on this phone, and why (lib/extrasState.ts betaFirstLook). A new install never sees it.
import { updatesByHand } from '../lib/updates';
import type { BetaSaid } from '../lib/extrasState';
import { Sheet } from './components';
import { UpdateWays } from './UpdateWays';

/** What the notice says about Extra shops and tabs, for this phone. */
export function betaNoticeWords(said: Pick<BetaSaid, 'v' | 'why'>): { head: string; body: string } {
  if (said.v === 'off')
    return {
      head: 'Extra shops and tabs are off for you',
      body: 'Custom tabs and every shop besides Coles, Woolworths and Aldi are now extras that are still being tested, while they’re made ready for the official version. You weren’t using any of them, so nothing you have has changed. If you’d like to use them, turn on Extra shops and tabs in Settings, Advanced.',
    };
  const why =
    said.why === 'server'
      ? 'They’re on because your Restock server has them on, so every phone joined to it has them.'
      : said.why === 'had'
        ? 'They’re on because you already had testing features turned on.'
        : 'Restock turned them on for you because you’re using custom tabs or shops besides Coles, Woolworths and Aldi, so everything you have stays just as it was.';
  return {
    head: 'Extra shops and tabs are on for you',
    body: `Custom tabs and every shop besides Coles, Woolworths and Aldi are now extras that are still being tested, while they’re made ready for the official version. ${why} The switch is in Settings, Advanced.`,
  };
}

export function ReadyNotice({ said, onClose }: { said: Pick<BetaSaid, 'v' | 'why'>; onClose: () => void }) {
  const beta = betaNoticeWords(said);
  return (
    <Sheet title="Getting ready for 1.0" onClose={onClose}>
      <p style={{ margin: 0 }}>Restock is getting ready for its official version, 1.0, on the App Store and Google Play. {updatesByHand() ? 'Two things changed' : 'One thing changed'} with this update.</p>
      {updatesByHand() && (
        <>
          <h3 style={{ margin: '4px 0 0' }}>Restock no longer updates itself</h3>
          <p className="small" style={{ margin: 0 }}>
            Check for updates and the Update available card are gone: an app on the App Store or Google Play can’t install its own updates. Restock still tells you when a new version is out (you can turn that off in Settings, About), but getting it is now one of these. Set one up now; they stay in Settings, About.
          </p>
          <div className="card flush">
            <UpdateWays />
          </div>
        </>
      )}
      <h3 style={{ margin: '4px 0 0' }}>{beta.head}</h3>
      <p className="small" style={{ margin: 0 }}>
        {beta.body}
      </p>
      <button className="btn primary block" onClick={onClose}>
        Got it
      </button>
    </Sheet>
  );
}
