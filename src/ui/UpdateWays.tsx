// 0.20.1: where the next version of the APK comes from, now Restock doesn't update itself: F-Droid
// (Restock's own repo), Obtainium, or the APK from GitHub. Shown in Settings, About (AboutPage,
// the APK's copy only) and once after updating (ReadyNotice). 0.20.3: one line and one button each. The F-Droid and Obtainium buttons open
// those apps at Restock when they're on the phone, and their web pages when they aren't.
import { lazy, Suspense, useState } from 'react';
import { FDROID_FINGERPRINT, FDROID_REPO, FDROID_REPO_ADDRESS, FDROID_REPO_PLAIN, LATEST_RELEASE, openUpdater, RELEASES } from '../lib/updates';
import { Icon, LoadingBar } from './components';

const RepoQr = lazy(() => import('./screens/SyncCodes').then((m) => ({ default: m.PairingQr })));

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
          <span className="small">
            Add Restock’s repository once and F-Droid installs each new version.{' '}
            <button className="link-btn" aria-expanded={qr} onClick={() => setQr((v) => !v)}>
              {qr ? 'Hide the QR code' : 'Show its QR code'}
            </button>
          </span>
        </span>
        <span className="update-way-btns">
          <button className="btn small primary" onClick={() => void open('fdroid')}>
            Open F-Droid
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
              {FDROID_REPO_PLAIN}
            </span>
            . Typed in, F-Droid shows a fingerprint to check. It should be{' '}
            <span className="mono" style={{ overflowWrap: 'anywhere' }}>
              {FDROID_FINGERPRINT}
            </span>
            . <a href={FDROID_REPO} target="_blank" rel="noreferrer">More about the repository</a>.
          </p>
        </div>
      )}
      <div className="update-way">
        <span className="grow">
          <span className="title">Obtainium</span>
          <span className="small">Watches Restock’s releases on GitHub and installs each new version.</span>
        </span>
        <span className="update-way-btns">
          <button className="btn small" onClick={() => void open('obtainium')}>
            Open Obtainium
          </button>
        </span>
      </div>
      <div className="update-way">
        <span className="grow">
          <span className="title">By hand</span>
          <span className="small">
            Download the newest APK from GitHub and install it over the top.{' '}
            <a href={RELEASES} target="_blank" rel="noreferrer">
              Every release
            </a>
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
