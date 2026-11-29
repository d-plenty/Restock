// 0.20.1: where the next version of Restock comes from, now it doesn't update itself: F-Droid
// (Restock's own repo), Obtainium, or the APK from GitHub. Shown in Settings, About (in place of
// Check for updates) and once after updating (ReadyNotice). The F-Droid and Obtainium buttons open
// those apps at Restock when they're on the phone, and their web pages when they aren't.
import { lazy, Suspense, useState } from 'react';
import { FDROID_REPO, FDROID_REPO_ADDRESS, LATEST_RELEASE, openUpdater, RELEASES } from '../lib/updates';
import { Icon, LoadingBar } from './components';

const RepoQr = lazy(() => import('./screens/SyncCodes').then((m) => ({ default: m.PairingQr })));

/** Why "Check for updates" went, in one sentence, wherever it's said. */
export const WHY_NO_UPDATER =
  'Restock no longer updates itself. This gets it ready for 1.0, the official version for the App Store and Google Play, where an app can’t install its own updates.';

export function UpdateWays() {
  const [qr, setQr] = useState(false);
  const [said, setSaid] = useState<string>();
  const open = async (which: 'fdroid' | 'obtainium') => {
    const name = which === 'fdroid' ? 'F-Droid' : 'Obtainium';
    const r = await openUpdater(which);
    setSaid(r === 'app' ? undefined : r === 'web' ? `${name} isn’t on this phone yet, so its page opened instead. It says how to get it.` : `${name} couldn’t be opened from here.`);
  };
  return (
    <div className="update-ways">
      <div className="update-way">
        <span className="grow">
          <span className="title">F-Droid</span>
          <span className="small">Add Restock’s own repository to F-Droid once, and F-Droid tells you about each new version and installs it.</span>
        </span>
        <span className="update-way-btns">
          <button className="btn small primary" onClick={() => void open('fdroid')}>
            Open F-Droid
          </button>
          <button className="btn small" aria-expanded={qr} onClick={() => setQr((v) => !v)}>
            {qr ? 'Hide QR code' : 'QR code'}
          </button>
        </span>
      </div>
      {qr && (
        <div className="update-way-qr">
          <Suspense fallback={<LoadingBar seconds={2} />}>
            <RepoQr code={FDROID_REPO_ADDRESS} label="QR code for Restock's F-Droid repository" />
          </Suspense>
          <p className="small" style={{ margin: 0 }}>
            In F-Droid: Settings, Repositories, the plus button, then scan this. Or type{' '}
            <span className="mono" style={{ overflowWrap: 'anywhere' }}>
              {FDROID_REPO_ADDRESS}
            </span>
            . <a href={FDROID_REPO} target="_blank" rel="noreferrer">More about the repository</a>.
          </p>
        </div>
      )}
      <div className="update-way">
        <span className="grow">
          <span className="title">Obtainium</span>
          <span className="small">Obtainium watches Restock’s GitHub releases and installs each new version.</span>
        </span>
        <span className="update-way-btns">
          <button className="btn small" onClick={() => void open('obtainium')}>
            Open Obtainium
          </button>
        </span>
      </div>
      <div className="update-way">
        <span className="grow">
          <span className="title">By hand, from GitHub</span>
          <span className="small">
            Download the newest APK and install it over the top. Nothing is lost.{' '}
            <a href={RELEASES} target="_blank" rel="noreferrer">
              More information on GitHub
            </a>
            .
          </span>
        </span>
        <span className="update-way-btns">
          <a className="btn small" href={LATEST_RELEASE} target="_blank" rel="noreferrer">
            <Icon name="download" size={16} /> Latest APK
          </a>
        </span>
      </div>
      {said && (
        <p className="small" role="status" style={{ margin: '0 14px 12px' }}>
          {said}
        </p>
      )}
    </div>
  );
}
