// 0.20.3: Settings → About, made for the copy of Restock it's in. Restock doesn't install its own
// updates (0.20.1), so the page says which copy this is, where its next version comes from, and
// offers only what applies there:
// - the APK (GitHub, Restock's own F-Droid repo, Obtainium): those three, and "Tell me when there's an update"
// - Google Play's copy: Google Play, and nothing about other places to get apps (Play's rules)
// - a build for the main F-Droid repository: F-Droid
// - the iPhone and iPad app installed from a computer: the newest file on GitHub and how to install
//   it, and "Tell me when there's an update"
// - the App Store's copy: the App Store
// Under it, the same links on every copy: what's new, the policies, the source code, reporting a problem.
import { version } from '../../../package.json';
import legal from '../../lib/legal.json';
import { updateSettings } from '../../lib/settingsDraft';
import { IPHONE_GUIDE, ISSUES, LATEST_RELEASE, openUpdater, SOURCE_CODE, SOURCE_WORDS, tellsAboutUpdates, updateSource, updateWaiting, type UpdateSource } from '../../lib/updates';
import type { Settings } from '../../types';
import { Icon, PageHero } from '../components';
import { Logo } from '../Logo';
import { UpdateWays } from '../UpdateWays';

/** Where the next version comes from, in a sentence, for each copy. */
export const UPDATES_COME: Record<UpdateSource, string> = {
  apk: 'Restock doesn’t install its own updates. New versions come one of these ways, and nothing is lost when you update.',
  fdroid: 'F-Droid keeps Restock up to date.',
  play: 'Google Play keeps Restock up to date.',
  sideload: 'New versions are installed from a computer, over the top of this one. Nothing is lost when you update.',
  appstore: 'The App Store keeps Restock up to date.',
};

/** "Tell me when there's an update", and how often: only on the copies nothing else keeps up to date. */
function TellMe({ settings }: { settings: Settings }) {
  const u = settings.updates;
  return (
    <>
      <label className="check about-line">
        <input type="checkbox" className="switch" checked={!!u?.notify} onChange={(e) => void updateSettings({ updates: { ...u, notify: e.target.checked } })} />
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span className="title" style={{ fontSize: 15 }}>
            Tell me when there's an update
          </span>
          <span className="small">A notification that brings you here. Restock asks GitHub for the newest version number when you open it; nothing is downloaded.</span>
        </span>
      </label>
      {u?.notify && (
        <label className="check">
          <span className="title" style={{ flex: 1, fontSize: 15 }}>
            How often
          </span>
          <select
            className="input"
            style={{ width: 'auto' }}
            value={u.everyDays === 7 ? 7 : 1}
            aria-label="How often to check for updates"
            onChange={(e) => void updateSettings({ updates: { ...u, everyDays: e.target.value === '1' ? 1 : 7 } })}
          >
            <option value={1}>Every day</option>
            <option value={7}>Every week</option>
          </select>
        </label>
      )}
    </>
  );
}

/** One line of the updates card with a single button or link on its right. */
function Way({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="update-way">
      <span className="grow">
        <span className="title">{title}</span>
        <span className="small">{sub}</span>
      </span>
      <span className="update-way-btns">{children}</span>
    </div>
  );
}

function ext(title: string, sub: string, href: string) {
  return (
    <a className="row about-link" href={href} target="_blank" rel="noreferrer">
      <span className="grow">
        <span className="title">{title}</span>
        <span className="small">{sub}</span>
      </span>
      <Icon name="external" size={18} />
    </a>
  );
}

export function AboutPage({ settings, onWhatsNew, onRead }: { settings: Settings; onWhatsNew: () => void; onRead: (doc: 'privacy' | 'disclaimer') => void }) {
  const source = updateSource();
  const waiting = tellsAboutUpdates() ? updateWaiting(settings.updates, version) : undefined;
  const inner = (title: string, sub: string, onClick: () => void) => (
    <button className="row" onClick={onClick}>
      <span className="grow">
        <span className="title">{title}</span>
        <span className="small">{sub}</span>
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );
  return (
    <>
      <PageHero id="s-about" mark={<Logo size={56} />} lead="Restock">
        <span className="about-version">
          <span className="tag normal">Version {version}</span>
          <span className="small">{SOURCE_WORDS[source]}</span>
        </span>
      </PageHero>

      <div className="eyebrow">Updates</div>
      <div className="card flush about-updates" data-search="check for updates update upgrade new version newer latest f-droid fdroid obtainium apk google play app store download install notify notification">
        {waiting && (
          <p className="banner green small" role="status" style={{ margin: '12px 14px 0' }}>
            <strong>Restock {waiting} is out.</strong> You have {version}.
          </p>
        )}
        <p className="small about-come">{UPDATES_COME[source]}</p>
        {source === 'apk' && <UpdateWays />}
        {source === 'play' && (
          <Way title="Google Play" sub="Restock’s page, where updates show.">
            <button className="btn small primary" onClick={() => void openUpdater('play')}>
              Open Google Play
            </button>
          </Way>
        )}
        {source === 'fdroid' && (
          <Way title="F-Droid" sub="Restock’s page in F-Droid.">
            <button className="btn small primary" onClick={() => void openUpdater('fdroid-own')}>
              Open F-Droid’s page
            </button>
          </Way>
        )}
        {source === 'sideload' && (
          <>
            <Way title="Newest version" sub="The file to install is restock-(version)-unsigned.ipa.">
              <a className="btn small primary" href={LATEST_RELEASE} target="_blank" rel="noreferrer">
                <Icon name="download" size={16} /> On GitHub
              </a>
            </Way>
            <Way title="How to install it" sub="Step by step, from a Windows, Mac or Linux computer.">
              <a className="btn small" href={IPHONE_GUIDE} target="_blank" rel="noreferrer">
                Open the guide
              </a>
            </Way>
          </>
        )}
        {tellsAboutUpdates() && <TellMe settings={settings} />}
      </div>

      <div className="eyebrow">About Restock</div>
      <div className="card flush">
        {inner("What's new", `What changed in ${version} and the versions before it`, onWhatsNew)}
        {inner('Privacy policy', `Updated ${legal.updated}`, () => onRead('privacy'))}
        {inner('Fine print', 'Not affiliated with the shops, no warranty', () => onRead('disclaimer'))}
        {ext('Source code', 'Restock is free and open source (GPL 3.0), on GitHub', SOURCE_CODE)}
        {ext('Report a problem', 'Known problems, and reporting one on GitHub', ISSUES)}
      </div>
    </>
  );
}
