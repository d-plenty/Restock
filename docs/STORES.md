# Restock on Google Play and the App Store

Restock isn't on either store yet. Since 0.15.1, the versions they'd take are built with every
release and attached to it **unsigned**, so they're ready when the accounts are. This page covers:

- what each store needs
- what's already been changed for them
- what's left to do, in order
- drafts of the forms each store asks you to fill in

The APK on GitHub and in Restock's own F-Droid repo stays as it is. It's the full version, with Extra
shops and tabs, and it's the one to use if you don't want a store.

## 0.20.3: what changed for the stores, and what the review found

**Changed in the app**

- **Settings → About is made for each copy** (`src/ui/screens/AboutPage.tsx`). Google Play's says Google
  Play keeps it up to date, with one button to its Play page. The App Store's says the App Store does.
  Neither mentions F-Droid, Obtainium, an APK, an .ipa or installing from a computer, and neither has
  "Tell me when there's an update". A test checks those words aren't there.
- **The store copies have the Pantry with Coles, Woolworths and Aldi only.** Extra shops and tabs
  (custom tabs, Costco, IGA, every other shop, shops you add, and the testing tools) isn't shown and
  can't come on (`extrasAllowed`, set from the channel). That settles the Costco question below: no
  store copy offers it. If a store copy joins a household that uses extras, they're put away on that
  phone; nothing is deleted anywhere.
- **No "release candidate" or "beta" wording in the store copies.** The switch is called Extra shops and
  tabs everywhere now; the store copies don't show it at all, and their footer says only the version.
- **What's new in a store copy** lists that copy's own changes (`inStores`), not the versions before it,
  and has no link to the releases page (which offers the APK).
- **Same signing key (decided 30 November 2026).** The Play copy and the APK are signed with the same
  key and share an app ID, so one installs over the other and nothing is lost. For that, enrol the
  existing key in Play App Signing when you create the app ("Use an existing key" / export and upload
  from the Java keystore), not a key Google makes. Moving from the APK to Play puts Extra shops and
  tabs away on that phone; moving back and turning the switch on brings them back.

**Found in review: decide or do before you submit**

1. **Play's closed test comes first** for a personal account: 12 testers opted in for 14 days in a
   row, then the production application (see below). Nothing in the app shortens that.
2. **The Data safety and App Privacy drafts were wrong to say nothing goes to the developer.** Two
   things do, and both must be declared (the drafts below are corrected):
   - **Send feedback** goes to `restock-prices.plentysoftware.org`: what the person wrote, up to three
     screenshots they chose, and diagnostics unless they untick it. Only when they press Send.
   - **Shared prices** (on unless turned off): the shelf prices the phone read from Coles, Woolworths
     and Aldi (shop, product, size, barcode, price, day). Nothing about the person.
3. **Reading the shops' websites is the main review risk, most of all at Apple** (guideline 5.2.2: an
   app that uses a third party's service should be allowed to). Restock reads public pages for one
   household at a person's pace, never signs in for prices, and says "not affiliated" in its fine
   print. Say that in the review notes; be ready for a rejection on it, and for a shop to complain.
4. **Signing in to Woolworths** happens on Woolworths' own page inside Restock. Apple may ask why;
   the answer is stock at the person's own branch. If they object, that button can be left out of the
   App Store copy without touching the rest.
5. **The App Store copy still names Android** where it's part of what the app does (sync with an
   Android phone, the server). Apple's rule against naming other platforms (2.3.10) is about
   marketing them; these are functions. Keep "Android" and "Google Play" out of the store listing
   text and screenshots.
6. **Foreground service videos** (Play) are still to record: Ready to sync, and the shop search test.
   The search test is behind Extra shops and tabs, so it can't be reached in the Play copy; say so in
   the form, or drop `dataSync` from the Play manifest in a later version.
7. **No App Store button yet.** The App Store copy's About says the App Store keeps it up to date but
   can't link to its page until the app has an ID. Add it then (`updates.ts`).
8. **Swift isn't compiled here.** The iPhone side of 0.20.3 is TypeScript only; GitHub's build is the
   check.

Checked in November 2026. Store rules change, so look again before you submit. The sources are at
the end.

## The versions

| Version | Where it comes from | Updates | How it's built |
| --- | --- | --- | --- |
| **APK** (`github`) | GitHub Releases, Restock's own F-Droid repo, Obtainium | F-Droid or Obtainium, or the newer APK by hand (0.20.1: Restock no longer updates itself) | `npm run android:apk` → `android/app/build/outputs/apk/github/release/app-github-release.apk` |
| **Google Play** (`play`) | Not published yet | Google Play | `npm run android:play` → `android/app/build/outputs/bundle/playRelease/app-play-release.aab`; unsigned on each release as `restock-<version>-play-unsigned.aab` |
| **iPhone from a computer** (`sideload`) | GitHub Releases (`restock-<version>-unsigned.ipa`) | Install the new one from your computer | `ios.yml` |
| **App Store and TestFlight** (`appstore`) | Not published yet | The App Store | `stores.yml`: `restock-<version>-appstore-unsigned.xcarchive.zip` on each release |

The web part of the app is the same in all of them. Each one finds out which version it is when it
starts (Android: `BuildConfig.CHANNEL`; iPhone: `RestockChannel` in `Info.plist`) and leaves out what
doesn't belong in that version.

## Google Play

### Already done (0.15.1)

- **No self-updating.** 0.20.1: no version of Restock updates itself any more. Check for updates,
  the native updater and the `REQUEST_INSTALL_PACKAGES` permission are gone from the app altogether.
  The APK keeps "Tell me when there's an update", which only says a new version is out and opens
  Settings → About; the Play and App Store versions don't have it (Play only allows that permission for apps whose main
  job is installing apps). The Play version says Google Play keeps it up to date; the APK says
  F-Droid, Obtainium or GitHub.
- **No "always run in the background" question.** `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` is removed
  from the Play version. Play only allows it for a few kinds of app. Instead, the background setting
  opens Android's battery list, where you find Restock and choose "Don't optimise".
- **Nothing about other app stores.** No link to Restock's F-Droid repo, and Coming soon doesn't list
  F-Droid.
- **Targets Android 16 (API 36).** That's what Play needs from 31 August 2026.
- **16 KB memory pages.** Nothing to do: Restock has no native libraries of its own.
- **No Google Play services, no Firebase, no ads, no tracking.** Nothing from Google is added.

### Still to do, in order

1. **A Google Play developer account.** It costs a one-off fee and needs Google's identity checks.
2. **Closed testing first.** A personal account made after 13 November 2023 needs **at least 12
   testers in a closed test, each opted in for 14 days in a row**, before it can apply for production
   access. Google then usually reviews within seven days. Family and friends with Android phones count.
3. **App signing.** Play App Signing holds the key that signs what people install. You upload with an
   upload key. **Decided: the same key signs both** (`~/.restock/signing.properties`), enrolled in Play
   App Signing as the app signing key, so the Play version and the APK install over each other. Never
   put it in the repository. They share an app ID, so a phone has one or the other, not both.
4. **Foreground services.** Play Console asks why the app uses each kind:
   - `connectedDevice`: Ready to sync, which keeps Restock listening for the household's phones on
     the Wi-Fi. It's off unless turned on, and it shows a notification.
   - `dataSync`: the shop search test in Diagnostics, only while one you started is running.

   Play asks for a short video of each.
5. **Fill in the forms** (drafts below): the Data safety form, the content rating questionnaire, the
   target audience (not for children), the privacy policy address, and the store listing (text,
   icon, screenshots, feature graphic).
6. **Before you submit, decide:**
   - **Costco.** Decided in 0.20.3: no store copy offers it (it's behind Extra shops and tabs, which
     the store copies don't have).
   - **Reading shop websites.** Restock reads the shops' public websites the way a browser does. Play
     has no rule against that, but a shop could complain to Google. Be ready to explain what Restock
     does: it reads prices for one person or household, at the rate a person would.

### Android developer verification (it affects the APK too)

Google is bringing in developer verification for apps installed on certified Android phones, from
any source, not just Play:

- It started in Brazil, Indonesia, Singapore and Thailand on **30 September 2026**.
- It goes worldwide **from 2027**.
- A developer verifies their identity once and registers their apps. The Android Developer Console
  does this for apps outside Play; Play Console registers Play apps itself.
- Without it, Restock's APK will still install, but only through Android's "advanced flow" (for
  people who know what they're doing) or a computer (ADB).
- There's a free limited distribution account for students and hobbyists: no ID, up to 20 devices.

**Worth doing before 2027**, so the APK keeps installing normally.

## The App Store and TestFlight

### Already done (0.15.1)

- **Nothing about installing from a computer.** The App Store version's Coming soon doesn't say
  "installed from a computer", and has no link to the sideloading guide. Nothing else in the app
  mentions sideloading.
- **No self-updating.** The iPhone app never had it.
- **A privacy manifest** (`ios/App/App/PrivacyInfo.xcprivacy`):
  - no tracking, and no data collected by the developer
  - the one "required reason" thing it does is read file times: in the folder the household shares
    (reason 3B52.1) and in its own files (C617.1)
  - Capacitor's own manifests cover what Capacitor does
- **Encryption.** `ITSAppUsesNonExemptEncryption` is already `false` in `Info.plist`. Restock encrypts
  the household's files with standard methods (AES, elliptic-curve keys), for the user's own data.
  Check that this counts as exempt for you: Apple's questions about it, and the US export rules
  behind them, are a legal matter.
- **No sign-in to anything of the developer's, no ads, no tracking, no in-app purchases.**

### Still to do, in order

1. **An Apple Developer Program membership:** US$99 a year, charged in Australian dollars at sign-up.
2. **Sign and upload:**
   - Download `restock-<version>-appstore-unsigned.xcarchive.zip` from a release and open it in
     Xcode's Organizer.
   - Distribute App → App Store Connect: Xcode signs it with your account as it uploads.
   - If Organizer won't take an unsigned archive, archive it yourself on a Mac. Run `npm run build`
     and `npx cap sync ios`, add `RestockChannel` = `appstore` to `Info.plist`, then Product → Archive.
3. **TestFlight.** The same upload is the TestFlight build:
   - Internal testers (up to 100 people on your App Store Connect team) can test straight away.
   - External testers need Apple's beta review first.
4. **App Store Connect forms** (drafts below): App Privacy, the age rating, the category (Shopping or
   Lifestyle), the privacy policy address, and the description, keywords and screenshots.
5. **Review notes.** Things Apple's reviewers will ask about, to explain up front:
   - **Plain http.** Since 0.15.2 the App Store version only allows it on the home network
     (`NSAllowsLocalNetworking`: IP addresses and `.local` names), to reach the user's own Restock
     server or Home Assistant at an address they typed. A name like `nas.lan` needs https there. The
     version installed from a computer still allows any address (`NSAllowsArbitraryLoads`).
   - **Local network.** It's for Wi-Fi sync with the household's phones, and iOS asks the user first.
   - **Shop websites.** Restock opens the shops' own public pages to read prices, like a browser.
   - **A demo.** Reviewers need to try it without a household: an empty Home's "Look around with sample
     items" does that.
6. **Costco:** decided in 0.20.3, as for Play: not in the App Store copy.

## Drafts for the forms

### Store listing

- **Name:** Restock
- **Short description (Play, 80 characters):** "Your pantry, shopping list and the prices at your shops, kept on your phone."
- **Description:** "Restock keeps your pantry and shopping list, and the prices at the
  supermarkets you use, on your phone. It tells you when something you buy is a good price, what's
  on special, and which shop is cheapest for your list. Share it with your household through iCloud
  Drive, your own Wi-Fi or your own Restock server: no account, nothing kept by anyone else. Free,
  open source, no ads."
  Check that every word is still true when you submit, and leave out anything that isn't in that
  version yet.

### Google Play: Data safety

The questions are about what the app sends off the phone to the developer or to others.

- **Does the app collect or share user data?** Yes, declare these two (0.20.3 review):
  - **Send feedback** (optional, only when the person presses Send): their message, screenshots they
    chose and diagnostics go to Restock's own server. Declare "Other user-generated content" and
    "Diagnostics", collected, optional, for app functionality, not shared, not used for tracking.
  - **Shared prices** (on unless turned off): shop prices the phone read. They aren't about the
    person and carry no identifier; if Google's form has no fitting type, say so in the notes.

  It also sends, as part of what the person asked for:
  - to the shops: what you search for and the products whose prices it checks, as a browser would
  - to your household's own folder or your own server: your household's data, sealed
  - to Open Food Facts: a barcode, when you look one up

  It's worth reading Google's definitions closely here. Data sent to a service the user chooses, as
  part of what they asked for, may not count as "collected". Be honest whichever way you answer.
- **Is data encrypted in transit?** Yes (https). A household's files are also sealed, so the folder
  or server only holds a jumble.
- **Can users ask for their data to be deleted?** It's all on the phone: Settings → Advanced →
  Erase everything. On a Restock server, its Delete.

### App Store: App Privacy

- **Data used to track you:** none.
- **Data linked to you / not linked to you:** answer as for Play: feedback ("Other User Content",
  "Diagnostics"; not linked to you, since there's no account) and shared prices. It isn't "Data Not
  Collected".

### Privacy policy

Both stores need a privacy policy at a web address. Since 0.15.2 it's
[docs/PRIVACY.md](PRIVACY.md) (and the fine print, [docs/TERMS.md](TERMS.md)): the same words the app
shows, made from them by `node tools/legal-pages/make.mjs` (a test fails if they drift apart). Its
address is `https://github.com/plentysoftware/Restock/blob/main/docs/PRIVACY.md`.

## Sources

- Google Play: [testing requirements for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465)
- Google Play: [REQUEST_INSTALL_PACKAGES policy](https://support.google.com/googleplay/android-developer/answer/12085295)
- Google Play: [target API level requirements](https://support.google.com/googleplay/android-developer/answer/11926878)
- Android Developers Blog: [Android developer verification rolling out to all developers](https://android-developers.googleblog.com/2026/03/android-developer-verification-rolling-out-to-all-developers.html)
- Apple: [membership fee](https://developer.apple.com/support/purchase-activation)
- Apple: [privacy manifest files](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files)
