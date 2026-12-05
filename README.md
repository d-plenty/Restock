<p align="center">
  <img src="docs/icon-512.png" width="112" alt="Restock icon">
</p>

<h1 align="center">Restock</h1>

<p align="center">
  <strong>Half price? Prove it.</strong><br>
  A free, open-source app for Android, iPhone and iPad that watches prices at Coles, Woolworths and Aldi,<br>
  and tells you when a special is real, when to wait, and when to swap.
</p>

<p align="center">
  <img alt="Version 1.1.0" src="https://img.shields.io/badge/version-1.1.0-ffcd00">
  <img alt="Android 8.0 or newer" src="https://img.shields.io/badge/Android-8.0%2B-00843d">
  <img alt="Licence: GPL-3.0" src="https://img.shields.io/badge/licence-GPL--3.0-012169">
  <img alt="No account, no ads, no tracking" src="https://img.shields.io/badge/no%20account%20·%20no%20ads%20·%20no%20tracking-grey">
</p>

<p align="center">
  <a href="https://github.com/plentysoftware/Restock/releases/latest/download/restock.apk"><img alt="Download the APK from GitHub" src="docs/badge-download-apk.svg" height="54"></a>
  <a href="https://restock.plentysoftware.org/"><img alt="Get it from Restock's own F-Droid repo" src="docs/badge-fdroid-repo.svg" height="54"></a>
  <a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/plentysoftware/Restock"><img alt="Get it on Obtainium" src="https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png" height="62"></a>
</p>

<p align="center">
  <a href="#get-it">Get it</a> ·
  <a href="#new-in-110">New in 1.1.0</a> ·
  <a href="#accessibility">Accessibility</a> ·
  <a href="#your-own-restock-server">Restock server</a> ·
  <a href="#iphone-and-ipad">On iPhone</a> ·
  <a href="#questions">Questions</a> ·
  <a href="#how-you-can-help">How you can help</a> ·
  <a href="BUILD.md">Build it</a> ·
  <a href="PRIVACY.md">Privacy</a>
</p>

<p align="center"><img src="docs/screenshots/showcase-0210.png" alt="Restock 0.21.0: Home and the Shopping list on a phone, and the Restock server's web page on a computer"></p>

| | | | |
|:---:|:---:|:---:|:---:|
| ![Home: the date, what you can save this week, and your shops](docs/screenshots/home-0210.png) | ![Pantry: everything you buy, with its price and shop](docs/screenshots/pantry-0210.png) | ![Shopping list: your list by shop, with what it costs and Compare shops](docs/screenshots/list-0210.png) | ![Compare shops: Shop around, or what it costs at only one shop](docs/screenshots/compare-shops-0210.png) |
| ![Shopping at one shop: tick things off as they go in the trolley](docs/screenshots/shopping-0151.png) | ![An item: the verdict, and Put it on my shopping list (now, when it's on special, or every week)](docs/screenshots/item-0210.png) | ![Products I buy: your product at each shop, with the cheapest marked](docs/screenshots/products-0210.png) | ![Price history: the chart, where today's price sits, and how often it's on special](docs/screenshots/price-chart-0111.png) |
| ![A shop's page: its catalogue, and your own things on special there](docs/screenshots/shop-specials-0210.png) | ![Add, in dark mode: the closest matches at your shops, ready to tick](docs/screenshots/add-dark-0151.png) | ![Add manually, in dark mode: Where should it go? Pantry, Shopping list, On special or Every week](docs/screenshots/add-manually-dark-0210.png) | ![More: Settings, Cards, Your shops and Receipts](docs/screenshots/more-0210.png) |
| ![Settings: search, your name, and one plain row for each page](docs/screenshots/settings-0210.png) | ![Dark mode in true black: Home](docs/screenshots/home-dark-0210.png) | ![Dark mode: Pantry](docs/screenshots/pantry-dark-0210.png) | ![Dark mode: Compare shops](docs/screenshots/compare-shops-dark-0210.png) |

The phone pictures are screenshots from a phone running Restock 0.21.0. Three were tidied on a computer afterwards: Settings is two screenshots joined into one, and More and Add manually were made from the same app running on a computer.

| | |
|:---:|:---:|
| ![The server's web page: Phones and admins](docs/screenshots/web-phones-0210.png) | ![The server's web page: Shop data (called Data before 1.1.0)](docs/screenshots/web-data-0210.png) |

The two web pictures use sample data.

> **Local first. Works without signal.** Your list, pantry and prices live on your phone, not in a cloud. In a shopping centre with no reception, your list still opens straight away, and you can tick things off, add items from your pantry or type new ones. It all syncs when you're back online. Only searching the shops for new products and live prices needs the internet. **A server is optional:** Restock works fully on its own, and your own Restock server adds things on top.

## Why

A yellow ticket doesn't tell you whether the price is actually low. Restock keeps the price history of the things **you** buy, at the shops **you** use, and answers one question in plain words: *is this special worth it?*

It's made in Australia, for Australian shoppers. It's free, it always will be, and it doesn't collect anything about you.

## What it tells you

| Label | Means |
|---|---|
| **Great deal** | 30% or more below its usual price |
| **On special** | 15% or more below its usual price |
| **Small saving** | Any drop below its usual price, even 5 cents |
| **Wait for a better sale** | On special, but it's been cheaper lately and usually comes back down |
| **Fake sale** | Marked as a special at its usual price |
| **Swap & save** | Something you'd happily buy instead is on special and cheaper per 100 g, litre or item |

The **usual price** is the middle of the prices when it wasn't on special, over the history you keep (8 weeks to start with, up to 12 months). New items show a "still learning" note until there's about 4 weeks of history.

## Highlights

- **Your shops, your items.** Coles, Woolworths and Aldi. With **Extra shops and tabs** turned on (Settings → Advanced; called Beta testing features before 0.20.3), also Costco, bottle shops (Bottle shop tab, 18+), chemists (Chemist tab), custom tabs of your own and any other shop's website: they aren't ready for 1.0 yet.
- **A General list too.** Besides each tab's shopping list there's **General**, a list only, for things that aren't in your pantry: Home Assistant puts anything there that matches nothing you track, or you add to it yourself. It comes along whichever list you shop.
- **Scan to add.** An open-source barcode scanner built in, with Open Food Facts lookup. A shop that lists that barcode has it ticked; at the others you tick what you buy.
- **Undo.** After most changes (Add to list, a tick, a delete, an edit, "Add all to my list"), a small **Undo** shows for a few seconds. One tap puts it all back, however many things changed.
- **Save settings.** Settings changes wait for a big green **Save settings** button, so you know when they're saved. Leaving with unsaved changes asks first.
- **Your own Restock server** (optional). Run [Restock server](https://github.com/plentysoftware/restock-server) on a NAS, mini PC or Raspberry Pi, or as an app in Home Assistant. **Your server is the house:** you name it, add phones with a code, and each phone chooses what it shares. It syncs around the clock, at home and away, runs your Home Assistant shopping list, and keeps your history. Its web page, and Server admin on an admin phone, look after the phones, the data and the server's settings. See [Your own Restock server](#your-own-restock-server).
- **Other sizes of this.** Tick a product and Restock shows the same thing in other packs (375 mL cans × 10, × 24, × 30), compared per litre or per 100 g, so a 10-pack on special doesn't slip past your usual 30-pack.
- **Sync with your household, no server needed.** Up to 6 phones in the same house share one pantry and shopping list, straight from one phone to another on your Wi-Fi. Away from home, phones can also sync through Nextcloud, another WebDAV server or a Syncthing folder, sealed so only your phones can read it. You pick what's shared: groceries, and each extra tab (Bottle shop, Chemist and your own), each on or off.
- **Your specials at each shop.** A button on Home for every shop you use, saying how many of your things are on special there. It opens just the things you buy that are on special at that shop (from your pantry and your shopping list), and nothing you don't. The shop's whole catalogue is one tap away, on its own site.
- **Shop around, or one shop.** Your list puts each item at its cheapest shop and suggests shopping around, unless it saves less than your minimum (a dollar to start with). Then it suggests the one shop that has everything, comparing the *same shopping* at each shop.
- **Background price checks** on Android's own scheduler, with alerts only for the deals you care about, plus a weekly deals summary on catalogue day.
- **Recall alerts.** Once a day Restock checks the official Australian recall lists (FSANZ, Product Safety Australia, TGA) against what you have.
- **Receipts** (optional). Scan, straighten and read receipts on the phone, and keep them as long as you choose.
- **Your own branch's prices.** Sign in to Woolworths inside Restock (on Woolworths' own page; your password never reaches Restock), or choose your Coles branch, and prices and stock are for your local shop.
- **Widgets, shortcuts, share-to-list**, automatic backups, Australian green-and-gold or plain themes, and accessibility settings.
- **Works without Google.** No Google Play services, so it runs on GrapheneOS, CalyxOS, /e/OS and other de-Googled phones.

<details>
<summary><strong>Every feature, in detail</strong></summary>

- **Tabs, kept apart**: **Pantry** for supermarkets, plus **Bottle shop**, **Chemist** and tabs of your own once **Extra shops and tabs** is on in Settings → Advanced (More → Create a custom tab). Extra tabs are marked **Extra**: they work the same way as the Pantry, they just haven't been tested as thoroughly yet. Each tab has its own items, categories, list and shops, and a search only goes to that tab's shops. Bottle shop asks once that you're 18 or over.
- **General list**: a shopping list with no pantry of its own. A Home Assistant add that matches nothing in your tabs goes there. You can add to it yourself too. Adding by hand to a tab's list works as before, even for words that match nothing (like "chips", to buy whatever's on special). Nothing else moves to General by itself. It's shared with the groceries.
- **Bottle shops**: Dan Murphy's, BWS, Liquorland, Liquorland Warehouse, Liquorland Cellars, The Bottle-O, Cellarbrations, Thirsty Camel and Porters Liquor. Beers say whether they're a single, a 6 pack or a case.
- **Chemists**: Chemist Warehouse, My Chemist (with Chemist Warehouse's prices), Amcal, Discount Drug Stores, Guardian / PharmaSave, Priceline Pharmacy, Soul Pattinson, TerryWhite Chemmart, Blooms The Chemist, Good Price Pharmacy, Direct Chemist Outlet, Star Discount Chemist, Capital Chemist, National Pharmacies and Chempro.
- **Costco** (a beta feature; off until you pick it with your supermarkets): everything Costco sells online, next to Woolworths, Coles and Aldi, shared with your household and server like any shop. Sign in to Costco in the app for member prices (optional). Restock only checks Costco when you search, one page at a time, like you browsing its website. Costco's website terms don't allow automated collection, so it's your choice to switch it on. Prices are Costco's online prices, which include delivery, so the warehouse can differ. If Costco changes or blocks its website, its prices stop until that's sorted. The shelf price in the warehouse can be typed in by hand.
- **Any other shop**: add its website and Restock finds its search page and reads the products and prices, with Save and test to check it works.
- **Pantry**: each item has My picks (what you buy at each shop, which can differ shop to shop) and Would also take (others you'd buy when they're cheaper, for Swap & save), on This size or Any size, and shops marked Not at this shop. Listed by shop then size, cheapest first, or A to Z. Swipe to add to your list or delete.
- **Add**: from Home's search box, a tab's **Add to pantry**, or the barcode button beside either. It searches the shops of the tab you're on. Tick what you buy at each shop, then **Review and add**.
- **You pick at each shop**: tick a product and Restock searches your other shops again for the same thing, so it's near the top there. Nothing is ticked for you: each other shop has **Find it** and **Not sold here**.
- **Search**: ranked by what you most likely mean: type "butter" and butter comes first, with peanut butter and butter chicken sauce further down; children's medicines only when you ask for them. Unit prices worked out the same way everywhere, a best-value sort, "On special only", recent searches, and fixes for Aussie names (snags, loo paper).
- **Scanning**: zxing-cpp inside the app. Normal barcodes, GS1 QR codes, Data Matrix and DataBar, from the camera or a photo, or type the number. **Scan several** walks your cupboard and fills your shopping list. Unknown barcodes fall back to the supermarkets' own data, a general search (an ingredient and strength for medicines) or reading the front of the pack.
- **Best match**: after a scan, the same product (brand, variant and size) is ticked at each shop. If the barcode only names the brand, you pick which one it is once and Restock ticks it everywhere and remembers.
- **Your branch's prices and stock**: sign in to your Woolworths account inside Restock, on Woolworths' own page, so your password only ever goes to Woolworths, and Restock shows your branch's prices and stock and can fill your Woolworths trolley. For Coles, tap **Choose your Coles branch** in My shops and tap your branch in Coles' own store finder; Restock picks up its number by itself. Without these, Restock shows online prices and leaves stock out.
- **Hold to preview**: press and hold any product for a bigger photo, its full name, size, price, ingredients, allergens and nutrition.
- **Shopping list**: Shop around first, with its stops and what it saves, then "If you only go to one shop" with HAS ALL or N MISSING for each, and what the missing ones would cost elsewhere. Views: **By shop · Aisle group · One list**. **Start shopping** sorts each shop **by aisle** (1 to 50, or 50 to 1), category or A–Z, with each thing's aisle at your Coles branch (Aisle: unknown where a shop doesn't say). Quantities, A to Z, Best value or Lowest price, share as text, or send to the Coles or Woolworths app. Type in the list and your pantry items come up first; or add the words as they are, or **Find the cheapest** to search the shops for a one-off buy.
- **Pick my milk**: a line added as words (by voice through Home Assistant, say) has a **Pick my milk** button. Pick the pantry item, and tick *Always use this for "milk"* to match it straight away next time. If nothing in your pantry matches ("chopsticks"), the picker searches the shops for it, the same as adding a new item.
- **Undo**: a small Undo after adding to the list, ticking, removing, editing and bulk changes. One tap undoes all of it, on every phone and the server too.
- **Save settings**: changes on a settings screen wait for **Save settings**. If you leave with changes not saved, Restock asks.
- **Price history**: a tab for each shop (always in the same order), then that shop's products smallest first. A chart over **1 month · 2 months · 3 months · 6 months · 1 year**, where today's price sits against the lowest, the usual special and the usual price, how often it's on special and when the next special is likely, and multi-buys counted at their price each.
- **This week**: deals, small savings and "wait for a better sale" for all your shops, or one shop at a time.
- **Specials**: this week's specials at your shops (Woolworths and Coles half price, Aldi Special Buys), filtered to **Suggested** (ones like what you buy) or **All specials**.
- **Alert me under $X** per item, and **stock-up tips** for things that rarely go on special.
- **Near me**: find every supermarket, bottle shop or chemist nearby from OpenStreetMap and pick your branch.
- **Shop health**: Home tells you if a shop hasn't worked for a day, and Settings → Help → Check my shops are working shows what went wrong.
- **Diagnostics**: what went wrong lately, shop by shop, **Send search details** to capture exactly what a shop sent back, and a recording of what a shop's website does when you add something to its trolley yourself (sign-in and personal details left out), so connections can be fixed.
- **Receipts** (optional): finds the receipt's edges, straightens it, makes it crisp black and white, and reads the shop, date and total with PaddleOCR on the phone. The photo reader (about 21 MB) is downloaded the first time you use it, after asking, and then works offline; Settings can remove it or get it again. The same reader reads a product's name from a photo when you add something without a barcode. Photos stay inside Restock, not in your gallery.
- **Recall alerts**: on by default, checked every 24 hours separately from price checks, matched against your tabs, lists and kept receipts, with the official notice one tap away.
- **Cards**: loyalty cards (member prices only count if you've added the card) and gift cards, with the barcode, card number, a PIN that stays hidden until you tap it, the balance and what you spent, an expiry reminder and photos. In a household, loyalty cards are shared unless you turn that off, and gift cards only if you turn that on (Settings → Your data → Household sync → Resync).
- **Your shops**: a button on Home for every shop you use. Each opens your own things on special there this week (items you track, and one-off lines on your list), with the shop's whole catalogue and its website one tap away.
- **Home screen widgets**: Deals, Shopping list and Quick actions, with your choice of background, transparency and text colour.
- **App icon shortcuts** (Scan, List, Receipt) and **Share to Restock** from any app.
- **Local sync**: up to 6 phones in a household pair by scanning a one-time QR code from the owner phone (it works once, for 10 minutes, and never contains the household's key), then sync straight to each other on the same Wi-Fi: when you open Restock, shortly after a change, and every 15 minutes or so in the background. Pantry, lists (ticks too), prices, categories and alerts, plus loyalty cards if you choose. The owner picks what the household shares (groceries and each extra tab) and each phone picks what it takes. Encrypted with a key only your phones have; no server and no account needed. If two phones change the same thing, the later change wins, except that a tick and a new amount on the same line both survive, and deleting something beats an edit made without knowing about it. **Sync away from home** (optional): Nextcloud, another WebDAV server, or the same folder on each phone (one Syncthing keeps in sync), sealed with the household's key, prices and photos aside. **Recovery key**: if the owner phone is ever lost, another phone takes over as owner with it.
- **Start fresh, restore, or join your household** on the first screen; **Erase everything and start fresh** at the bottom of Settings (it asks twice).
- **Your data** (Settings → Your data, 1.1.0): how your data moves, in two pages. **Household sync** says whether everything is kept somewhere else (phone sync, a folder backup or your Restock server all count), then your server, Wi-Fi and away from home. **Backups** has export, import, automatic backups and Move your cards.
- **Backups**: export and restore exactly the parts you pick, plus optional automatic backups into a folder you choose. Lock any backup with a password (encrypted on the phone). Restock also keeps a copy from just before each update, so an update can be undone.
- **Spreadsheets**: export your pantry, shopping list and price history as CSV files for Excel, Google Sheets, LibreOffice or Numbers.
- **Make it yours**: Light, Dark or System, with true black for OLED screens; the default theme or Simple; an accent colour, a theme colour and an app icon colour, from 13 plain colours or Restock's own colour wheel; and Animations (the opening and the holidays).
- **Accessibility**: the first step of setup and its own page in Settings: text size, bold text, high contrast, easier reading spacing, bigger buttons, no swiping, less motion and more. See [Accessibility](#accessibility).
- **Updates**: from 0.20.1 Restock doesn't update itself (the app stores don't allow it, and it's getting ready for them). It still tells you when a new version is out (**Tell me when there's an update**, which you can turn off). Add [Restock's own F-Droid repo](https://restock.plentysoftware.org/) or use Obtainium and they keep it up to date; Settings → About has a button for each, or download the newest APK yourself. About is made for the copy you have (0.20.3): the APK shows those three, the iPhone and iPad app shows the newest file and how to install it, and the copies for Google Play and the App Store say the store keeps them up to date.
- **Shared prices**: one switch, on unless you turn it off (Settings → Privacy and sharing, or setup). Your phone downloads 8 weeks, 6 months or 12 months of shared history for your shops from [restock-prices](https://github.com/plentysoftware/restock-prices) (Restock's own collection of Coles, Woolworths and Aldi prices, from its collector and from phones), weekly or every day, so new items get a fair verdict from day one. In return it shares the shelf prices it reads from those shops (shop, product, size, barcode, the price and the day). Prices you type in yourself never go, nothing about you is ever included, and the data is free on GitHub and will never be sold. See [Shared prices](#shared-prices).
- **Shop data**: Settings → Shop data (called Your data before 1.1.0) shows what you spent (from what you tick off), where, what specials saved, and any item's price over time, on the phone alone or, with **Share my spending with the server** (on unless you turn it off), your household's figures from your Restock server.
- **Feedback**: Settings → Send feedback sends a message (with screenshots and diagnostics if you like) straight to the people who make Restock. No GitHub account needed.

</details>

## iPhone and iPad

Restock runs on iPhone and iPad (one app for both), with the same screens as Android. It is not on the App Store or TestFlight yet, so for now it's installed from a computer, and with a free Apple Account it has to be installed again every 7 days (your data stays). It syncs with a Restock server, with an Android phone over your Wi-Fi, and with other iPhones and iPads through a shared iCloud Drive folder or a Nextcloud or WebDAV folder. Prices are checked in the background too: a little at a time, and a longer check from your set time while the iPhone is charging and on Wi-Fi (iOS picks the exact moment). One thing isn't possible because of Apple's restrictions: the app updating itself. Still to come there: the App Store, and home screen widgets. **[How to install it, the warnings, and what's different](docs/IPHONE.md).** The file is `restock-<version>-unsigned.ipa` on the [releases page](https://github.com/plentysoftware/Restock/releases).

## New in 1.1.0

- **Your data and Shop data.** Settings is regrouped to match the Plenty apps. **Your data** is how your data moves: **Household sync** and **Backups** are inside it now, each saying how it stands (who you sync with and when, and your last backup). What Restock has learned from the shops (your spending, prices over time and what's stored) is now called **Shop data**. The server's page says Shop data too.
- **Searching Settings finds pages too,** by their name or what they cover: "spending" finds Shop data, "your data" finds Your data.
- **Server admin on the phone uses the server page's names:** Phones and admins, and Server settings.
- **Tidied:** Home's search box says "Search or add something", so it fits on a phone. Pages that still said Restock was getting ready for 1.0 don't any more.
- **Under the hood:** the map library and the build tools are up to date, and a security warning in a build tool is fixed. A full check of the app and the server for security and privacy, with nothing serious found.

## New in 1.0.3

- **Price checks say what they're doing.** Switching tabs no longer makes a check look as if it started again. It shows its count from the start, and says when it's waiting for another check or syncing with your household first.
- **The last price check, step by step** (Settings → Advanced → Diagnostics): where each check spent its time, shop by shop, with Copy.
- **"Is this you?" asks for the number.** Type the two numbers the browser shows, then Yes. Three wrong numbers block it.
- **How often to look:** Server admin → every 5, 10 or 15 seconds while Restock is open.

## New in 1.0.2

- **Home Assistant, in order.** The address, the token, **Test**, then pick your list from Home Assistant's own. It turns on by itself once the test works, on the phone and on your server's page.
- **More than one Home Assistant list.** Pair each with one of your tabs (Bunnings with Tools, say). Each is just that tab's list both ways, and what matches nothing still goes on that tab. One list, sorted for you, is still the usual.
- **Your server: a yes when signing in, your choice.** Off, away from home only, or everywhere (Sign-in and security). Risky changes always need one; **Test** checks it works. With more than one admin phone, the others close "Is this you?" and say who answered.
- **Holiday pictures, not cut off.** The Animations page's pictures show the tree and presents; an iPad on its side or a computer shows them in the opening too.
- **Forgot your server's passphrase?** Its sign-in page and Change the passphrase say how to reset it.

## New in 1.0.1

- **Restoring keeps your names.** When you restore from a backup, **Tidy up item names** is now off until you turn it on, so your pantry and list names come back exactly as they were.
- **Restoring brings your server back.** Restore on the first screen with **Connections** ticked (in a backup locked with a password, made on an admin phone), and **Open Restock** now joins your Restock server as well. Before, only the small **Join the server** button did, and the backup's code was lost if you tapped Open Restock.

## New in 1.0.0

Restock 1.0: no more "release candidate".

- **A new app.** 1.0.0 is `org.plentysoftware.restock` (the test versions were `family.plenty.restock`), so it installs beside them rather than over the top, on Android and on iPhone and iPad. To bring your things across: in the old Restock, Settings → Your data → Backups → Back up now; open 1.0.0 and tap Import from backup on the first screen. If you share with your household or a Restock server, join it again from Settings → Your data → Household sync (and remove the old phone from the server's page). Shop sign-ins are signed into again. Then delete the old Restock. F-Droid and Obtainium see it as a new app too: add it again. Shared prices and feedback now go to `restock-prices.plentysoftware.org`.

- **Search starts with your own things.** Type on Home and your pantry comes up first, then what's on your shopping lists, as you type, on the phone. Tap the cart (or the − and +) to put one on your list, or the row to open it. Nothing of yours? One big button searches your shops for it. The shopping list's add box shows what's on your lists too.
- **A deal you tap stays that deal.** Adding from a shop's specials page, or a shop's row on an item's page, keeps it at that shop as that product, and a multi-buy goes on as the whole set: Woolworths' 2 for $23 goes on as 2 at Woolworths, so the deal counts. Shopping around no longer quietly moves it to Coles.
- **"Cheaper at Coles".** If another of your products for the item is cheaper for the same amount (5% or 50c or more), Restock asks first: the cheaper one, or yours anyway. It always asks; Settings → Shopping list turns it off.
- **When it's on special means a real special.** It waits for a sale Restock believes (not a fake special, not "wait for a better one"), as big as the item's alert setting (15% off for most), and the cheapest way to buy it right now. It goes on the list at that shop. Now and When it's on special switch each other off.
- **Two repeats.** Your big shop day can have a second repeat: every week for milk and bread, every 2 weeks for cream cheese. The first time you pick one, both are set (and you say whether the 2-weekly ones are first bought this coming shop or the next); if you already had a plan, turn the second on in Settings → Shopping list → Big shop day. Each item uses one or the other.
- **Wait for a better special, with numbers.** Its card shows the shop's saving, and tapping it shows the shop's "was" price and the lowest price lately. And it's only for things the shop has on special: one at its usual price isn't on the specials page any more.
- **Fixed:** the cart button on "Wait for a better special" cards did nothing; the strip behind the clock stayed navy on holidays.
- **The first holiday asks.** The first time Restock opens on a holiday, it asks whether to keep the holiday animations, with a way straight to the switches.
- **Phones say their version, or aren't synced with.** Phone to phone (Wi-Fi, a shared folder, iCloud Drive), Restock 0.20.2 and older aren't synced with any more: update every phone. Through a Restock server they still are, from 0.20.0.
- **A Content-Security-Policy** for the app's page: scripts only from the app itself.

## Older versions

What changed in every version, the test versions before 1.0.0 included, is on the [releases page](https://github.com/plentysoftware/Restock/releases).

## Accessibility

Restock is meant for everyone. Accessibility is the first step of setup (there's a button for it on the welcome screen too), and it has its own page in Settings:

- **Text size** in Restock, on top of your phone's own: Normal, Large, Larger, Largest. Nothing gets cut off.
- **Bold text**, **High contrast**, **Easier reading spacing** (more space between letters, words and lines, which can help with dyslexia) and **Underline links**.
- **Bigger buttons**: every button and tick box at least finger-sized.
- **No swiping**: rows stay put; everything a swipe does has a button too.
- **Less motion**: no sliding or popping (also when your phone asks for less motion).
- **Messages stay longer**: messages and their Undo stay three times as long.
- Works with **TalkBack** and your phone's own display settings. Every button says what it does, and colours are never the only way something is shown.
- **Checked against WCAG 2.2 AA:** The main screens were run through an automatic audit (axe) for 0.10.7 and again for 0.10.8, in light and dark, on the phone and the web page, and what it found was fixed. An automatic audit doesn't catch everything, so if something is hard to use, please say so in Settings → Send feedback.

## Private by design

- Everything lives in a database **on your phone**, and works offline. No account, no ads, no analytics, no tracking.
- If you run your own Restock server, it holds your household's data (what each phone chooses to share) so it can work around the clock. It's yours, at home; keep its data folder private. Card numbers and shop sign-ins stay on your phones unless you choose to share cards.
- No Google Play services, Firebase or ML Kit, so it runs on de-Googled phones (GrapheneOS, CalyxOS, /e/OS).
- Every permission is optional and explained, and asked for only when a feature needs it.
- The app talks directly to the shops and a few open services (Open Food Facts, OpenStreetMap, the official recall lists, and GitHub for updates and the shared price history), and to your own Home Assistant and Restock server if you connect them. **Nothing about you goes to the people who make Restock.** They get feedback only if you send it, and, with Shared prices on (the default), the shelf prices your phone reads from Coles, Woolworths and Aldi, which are published for everyone. Turn it off in Settings → Privacy and sharing.
- **Your server never contacts the shops.** Only your phones do.
- **Erase everything** (at the bottom of Settings) deletes your data, signs you out of the shops inside Restock and clears what the app saved, files it shared included. Backups can be locked with a password.

Read the full **[privacy policy](PRIVACY.md)** and the **[fine print](DISCLAIMER.md)**.

## Get it

Android 8.0 or newer, including de-Googled phones. Pick one:

- **Download the APK:** **[restock.apk](https://github.com/plentysoftware/Restock/releases/latest/download/restock.apk)** is always the newest version, or pick one from **[Releases](../../releases)**. Open it on your phone and allow the install. To update, install the newer APK over the top; nothing is lost. From 0.20.1 Restock doesn't update itself, so F-Droid or Obtainium (next) are the easy way to stay up to date.
- **F-Droid (Restock's own repo):** open **[restock.plentysoftware.org](https://restock.plentysoftware.org/)** on your phone and tap *Add to F-Droid*, or scan its QR code in F-Droid → Settings → Repositories. [This link](https://fdroid.link/#https://restock.plentysoftware.org/repo?fingerprint=74b35f1e9885dafc7c38a3cf9c7a503343a4156580760e4d257b531e74c908d6) adds it in one tap, fingerprint included. The repo's fingerprint (SHA-256) is `74b35f1e9885dafc7c38a3cf9c7a503343a4156580760e4d257b531e74c908d6`: if F-Droid shows you one, it should match. Then install Restock from F-Droid and it keeps it up to date. Works with F-Droid, Droid-ify and Neo Store. Restock isn't in the main F-Droid repository yet.
- **Obtainium:** tap the Obtainium badge at the top on your phone, or add `https://github.com/plentysoftware/Restock` in [Obtainium](https://github.com/ImranR98/Obtainium).
- **iPhone and iPad:** the app is installed from a computer for now. See [iPhone and iPad](#iphone-and-ipad). 

All three Android ways are the same APK, signed with the same key, so you can switch between them and updates install over the top. Nothing is lost.

**Check your download (optional):** each release lists the APK's SHA-256 checksum. On Linux, `sha256sum restock-1.1.0.apk` (on macOS, `shasum -a 256 restock-1.1.0.apk`) should print the same.

**Moving to a new phone?** On the old phone, Settings → Your data → Backups → **Export data**, then **Import from backup** on the new phone's first screen. If your household syncs, the new phone can simply **Join your household** (or **Join your server**) instead.

**Build it yourself:** see **[BUILD.md](BUILD.md)**. About 20 minutes the first time, on Linux, macOS or Windows.

### Updating

- **Android:** F-Droid or Obtainium does it for you once set up (Settings → About has a button for each). By hand: install the new version over the one you have, from any version. Nothing is lost. Restock tells you when there's a new version but no longer installs it (0.20.1).
- **iPhone and iPad:** install the new `.ipa` over the top, from a computer. Your data stays.
- **On a Restock server:** update the server too. Phones and servers from 0.20.0 on work together (0.20.3; it was 0.14.0); a phone on something older is asked to update first, and keeps everything it has. Backup files made before 0.20.0 can't be opened any more.

## Your own Restock server

[Restock server](https://github.com/plentysoftware/restock-server) is optional. It's a small server you run at home: on a NAS (TrueNAS, Synology, QNAP, Unraid), a Raspberry Pi 4 or 5, a mini PC, or as an app in Home Assistant. One `docker run` command, or a Compose file for Dockge, Portainer and TrueNAS. Then:

- **It's the house.** You name it on its web page and add each phone with a one-time code (from the web page, or from an admin phone). Each phone chooses what it shares: groceries always; extra tabs, receipts and loyalty cards only if you turn them on. Gift cards stay on the phone unless you turn on sharing them, and the server never keeps their numbers or PINs.
- **It syncs around the clock,** at home and away, and keeps your household's history.
- **It runs your Home Assistant shopping list** for everyone, even with every phone closed.
- **Its web page looks after the server** (0.18.3): Phones and admins, Shop data (how much of each kind, export, import, backups, how long it's kept, delete), and Server settings: the household, the addresses at home and away, signing in, Home Assistant, updates and moving. Signing in with the passphrase, and each risky change, needs a yes on an admin phone too, like two-factor. The shopping list, pantry and shops are on the phones.
- **Server admin on an admin phone** (Settings → Your data → Household sync → Restock server) does most of the same from the phone.
- **Your spending and price charts** are in Shop data on each phone (Settings → Shop data).

The server can read what your phones share with it, so it can do all this. It's your server, so keep its data folder and backups private. Traffic between phones and the server is encrypted, even on plain http at home. The [server's README](https://github.com/plentysoftware/restock-server) has the install steps for each machine.

## Restock on iPhone

There's an iPhone and iPad app: see [iPhone and iPad](#iphone-and-ipad). Since 0.18.3 a Restock server's web page looks after the server only (its phones, data and settings), so it's no longer a way to shop on an iPhone. The first time it opens in a browser, it deletes the copy of the household the earlier page kept there.

## Home Assistant

Your shopping list in [Home Assistant](https://www.home-assistant.io), both ways: add, tick or take something off in Restock and Home Assistant's list changes too, and the other way round. Say *"Okay Nabu, add milk to my shopping list"* and milk is on your Restock list.

1. In Home Assistant, open your profile (your name, bottom left) → **Security** → **Long-lived access tokens** → **Create token**. Call it Restock and copy it.
2. In Restock, go to **Settings → Your data → Household sync → Home Assistant**. Type the address you open Home Assistant with (`http://homeassistant.local:8123`, its IP address like `http://192.168.1.50:8123`, your Nabu Casa `https://….ui.nabu.casa` address or a Tailscale one), paste the token and tap **Test connection**.
3. Pick the list (`todo.shopping_list` unless you use another), turn on **Sync with Home Assistant**, and tap **Save settings**.

Good to know:

- **Voice adds:** if what you said is clearly one of your items (the Pantry first, then your other tabs), it's added to that list, with its price and cheapest shop. If it could be more than one, it's added as the words on that list, with a **Pick my milk** button on every phone and on the web. If it matches nothing at all ("chopsticks"), it goes on the **General** list.
- **Pick my milk:** pick the item, and tick *Always use this for "milk"* to have it match straight away next time, for the whole household. Or keep it as just "milk".
- **One phone per household.** Without a server, only one phone syncs with Home Assistant, so nothing gets added twice; your other phones get the changes through your household's sync. Turning it on on another phone asks to move it there.
- **With a Restock server,** Home Assistant is set up on the server's web page instead, and runs around the clock for everyone on the server. Phones on a server don't run their own.
- **If Home Assistant's list comes back empty** (while Home Assistant is starting up, say), Restock changes nothing and looks again. Only if it's still empty a couple of minutes later does it take those lines off your Restock list too.
- **Needs Home Assistant 2024.8 or newer**, with a to-do list such as the Shopping list integration. The Shopping list and General sync, plus any line that came from Home Assistant wherever it went.
- **Private:** without a server, the phone talks straight to your Home Assistant. Only the list's lines and ticks go there. The token stays on that phone, sealed, and is never shown again or synced. It only goes in a backup with **Connections** ticked, in a file locked with a password or one sent straight to another phone. Plain `http://` only works for a Home Assistant at home or on Tailscale; anywhere else use `https://`.

## Questions

<details>
<summary><strong>Do I need a server?</strong></summary>

No. Restock is local first: it works fully on your phone, with no account and no server. Phones in the same house can sync straight to each other on your Wi-Fi. A [Restock server](#your-own-restock-server) is optional: it adds sync around the clock, Home Assistant for everyone, each phone's backup, and a web page with your household's data and the server's settings.
</details>

<details>
<summary><strong>Is it on Google Play or the App Store?</strong></summary>

Not yet. Android phones can install it from [GitHub](https://github.com/plentysoftware/Restock/releases/latest/download/restock.apk), [Restock's own F-Droid repo](https://restock.plentysoftware.org/) or Obtainium (see [Get it](#get-it)). It isn't in the main F-Droid repository yet. The iPhone and iPad app is installed from a computer: see [iPhone and iPad](#iphone-and-ipad). The versions for Google Play and the App Store are built with every release: [what's left before they can go on the stores](docs/STORES.md).
</details>

<details>
<summary><strong>Is it really free? What's the catch?</strong></summary>

No catch. No ads, no account, no subscription, no data collection, nothing to sell. It's [open source (GPL-3.0)](LICENSE), so anyone can read the code and check.
</details>

<details>
<summary><strong>Is installing an APK safe?</strong></summary>

Android asks you to allow installs from your browser or file app the first time; that's normal for any app outside Google Play. Every official release is built from this code and signed with Restock's own key, so Android only installs updates that come from the same place. Each release lists the APK's checksum so you can check the file you downloaded.
</details>

<details>
<summary><strong>Which shops does it work with?</strong></summary>

Coles, Woolworths and Aldi; bottle shops (Dan Murphy's, BWS, Liquorland, The Bottle-O, Cellarbrations, Thirsty Camel, Porters and more); chemists (Chemist Warehouse, Priceline, TerryWhite Chemmart, Amcal and many more); and any other shop's website you add. The full list is under [Every feature, in detail](#highlights). It's made for Australian shops.
</details>

<details>
<summary><strong>Where do the prices come from?</strong></summary>

Your phone asks each shop's own website, the same way you would by visiting it, one item at a time with a pause in between, and only for the things you track. Nothing goes through Restock's makers. A Restock server never asks the shops: only the phones do. See [Private by design](#private-by-design).
</details>

<details>
<summary><strong>Can my partner and I share one list?</strong></summary>

Yes. With **local sync**, up to 6 phones share one pantry and shopping list, straight from phone to phone on your home Wi-Fi, with no account and no server needed. Start a household on one phone (Settings → Your data → Household sync → **Start a household here**), pick what it shares (groceries, and any extra tabs), and scan its one-time code with the others. Changes made away from home catch up when you're both back on the Wi-Fi, or straight away through Nextcloud, another WebDAV server or a Syncthing folder. Or run your own [Restock server](#your-own-restock-server): phones sync through it from anywhere, and you can use Restock in a browser and on iPhone.
</details>

<details>
<summary><strong>The phones won't find each other</strong></summary>

Both need to be on the same Wi-Fi at the same time, with Restock allowed to find devices on the network. Guest networks and some routers stop phones seeing each other ("client isolation" or "AP isolation"); turn that off or use your main network. If Android is strict about battery, let Restock run in the background when it asks. Still stuck? [Open an issue](../../issues/new/choose).
</details>

<details>
<summary><strong>Will it drain my battery or data?</strong></summary>

Not noticeably. Background price checks run on Android's own scheduler, only when there's a connection and the battery isn't low, and only for the items you track. You choose how often, or turn them off. Shared price history, if you turn it on, downloads roughly 10 to 40 MB a week, on Wi-Fi only unless you change that.
</details>

<details>
<summary><strong>A price is wrong, or a shop stopped working</strong></summary>

Shops change their websites without warning, so connections break now and then. Open a [**Shop stopped working**](../../issues/new?template=store-broken.yml) or [**Wrong product or price**](../../issues/new?template=product-mismatch.yml) issue. Settings → Advanced (turn on Testing and repair tools) → Diagnostics → **Send search details** makes a file that usually lets it be fixed fast.
</details>

<details>
<summary><strong>I added something by mistake</strong></summary>

Tap **Undo**. It shows for a few seconds after most changes, on the phone and on the web, and puts back everything that one change did, even "Add all to my list".
</details>

<details>
<summary><strong>How do I keep my data safe?</strong></summary>

Everything lives on your phone, so keep a copy somewhere else. Any of these counts, and you can use one, two or all of them:

1. **Phone-to-phone sync:** the other phones in your household hold a copy. Works offline, with no server.
2. **Automatic backups into a folder:** a folder on the phone, or one that Nextcloud, Syncthing or a drive app keeps in the cloud.
3. **Your own Restock server in Docker,** on a Raspberry Pi, mini PC or NAS: [step-by-step guides for each](https://github.com/plentysoftware/restock-server#which-machine).
4. **The same Restock server as a Home Assistant app,** if you run Home Assistant OS: [how to install it](https://github.com/plentysoftware/restock-server#as-a-home-assistant-app-no-docker-needed).

Settings → **Your data** shows at a glance how your sync and backups stand, and names anything that needs you. With only sync or a server, Restock suggests a backup on the phone as well: sync copies mistakes to every phone, and a server can be down when you need it. Even weekly backups kept for 4 weeks (one tap: **Back up weekly, keep 4**) cover that. You can also **Export a backup** any time. Backups can include loyalty card numbers, so keep them private. Uninstalling Restock deletes its data.
</details>

<details>
<summary><strong>How do I move to a new phone?</strong></summary>

On the old phone, Settings → Your data → Backups → **Export data**, then choose **Import from backup** on the new phone's first screen. If your household syncs, the new phone can simply **Join your household** (or **Join your server**) instead, and everything comes across.
</details>

<details>
<summary><strong>How do I update it?</strong></summary>

F-Droid or Obtainium updates it for you once it's set up (Settings → About has a button for each). Or install the newest [restock.apk](https://github.com/plentysoftware/Restock/releases/latest/download/restock.apk) over the one you have: nothing is lost. Restock tells you when there's a new version (you can turn that off). With a Restock server, update the server too. See [Updating](#updating).
</details>

<details>
<summary><strong>Is signing in to Woolworths safe?</strong></summary>

Yes. You sign in on Woolworths' own page inside Restock, so your password only ever goes to Woolworths. It lets Restock show your own branch's prices and stock, and fill your Woolworths trolley. For Coles, you just choose your branch: no sign-in.
</details>

<details>
<summary><strong>What does Shared prices send?</strong></summary>

Only the shelf prices your phone reads from the shops: the shop, product, size, barcode, price and day. Prices you type in yourself never go, nothing about you is ever included, and the collected prices are free on [GitHub](https://github.com/plentysoftware/restock-prices) and will never be sold. In return, new items get a fair verdict from day one. Turn it off any time in Settings → Privacy and sharing.
</details>

<details>
<summary><strong>How do recall alerts work?</strong></summary>

Once a day, Restock checks the official Australian recall lists (FSANZ, Product Safety Australia and the TGA) against your pantry, lists and kept receipts, and tells you if something you have is recalled, with the official notice one tap away. It's on unless you turn it off.
</details>

<details>
<summary><strong>Are my receipts private?</strong></summary>

Yes. Receipts are straightened and read on the phone itself. The reader (about 21 MB) is downloaded once, after asking, then works offline. You choose how long receipts are kept, and they only go to your household or server if you turn that on.
</details>

<details>
<summary><strong>Why does the iPhone app need installing again every week?</strong></summary>

Restock isn't on the App Store yet, so it's installed from a computer. With a free Apple Account, Apple makes apps installed that way stop after 7 days. Install it again and your data stays. See [iPhone and iPad](#iphone-and-ipad).
</details>

<details>
<summary><strong>I forgot my Restock server's passphrase</strong></summary>

See [Forgot your passphrase?](https://github.com/plentysoftware/restock-server#forgot-your-passphrase) in the server's README: one command on the server resets it, and your household, phones and data are kept.
</details>

<details>
<summary><strong>How do I start again?</strong></summary>

Settings → **Erase everything and start fresh**, at the bottom (it asks twice). Make a backup first if you might want anything back.
</details>

<details>
<summary><strong>How do I tell you about a problem or an idea?</strong></summary>

Settings → **Send feedback** sends a message (with screenshots and diagnostics, if you like) straight to the people who make Restock, with no GitHub account needed. Or open an [issue](../../issues/new/choose), start a [discussion](../../discussions), or email [support@plentysoftware.org](mailto:support@plentysoftware.org).
</details>

## How you can help

Restock is built by one person in their spare time. Prices, shops and websites are different all over Australia, so the most useful help is often just **trying it where you live and telling us what you find**.

| If you... | You can help by... |
|---|---|
| **Shop anywhere in Australia** | Using it for a couple of weeks and telling us what you find: **Settings → Send feedback** in the app, or [an issue here](../../issues/new/choose). We especially want people in every state and territory, and in regional towns. |
| **Notice a shop isn't working** | Opening a [**Shop stopped working**](../../issues/new?template=store-broken.yml) issue. In the app, Settings → Advanced (Turn on testing features) → Diagnostics → **Send search details** saves exactly what the shop sent back. Attach that file and it can usually be fixed fast. |
| **See the wrong product or price** | Opening a [**Wrong product or price**](../../issues/new?template=product-mismatch.yml) issue with the barcode and what the shelf says. |
| **Use a bottle shop or chemist** | Testing it! These connections are the newest and least tested. |
| **Run a Restock server** | Running `docker compose exec restock-server node scripts/try-search.mjs` and telling us which shops answer your server. Problems with the server itself go in [its own issues](https://github.com/plentysoftware/restock-server/issues). |
| **Have a computer** | Running the [search test tools](tools/README.md): they search every shop from your computer and save what came back, so searches can be checked and fixed against real results. |
| **Have an iPhone or iPad** | Trying the app ([iPhone and iPad](#iphone-and-ipad)) and telling us what's different from Android. |
| **Write code** | Picking up an issue labelled [`good first issue`](../../labels/good%20first%20issue) or [`help wanted`](../../labels/help%20wanted). Shop connections, accessibility and the features still to come are all open. Start with [CONTRIBUTING.md](CONTRIBUTING.md). |
| **Have an idea** | Starting a thread in [Discussions → Ideas](../../discussions/categories/ideas). |
| **Like it** | Starring the repo and telling a mate. That's how a free app gets found. |

Please don't post anything private (card numbers, PINs, backup files, export files, your address) in issues. Crop screenshots if you need to.

## Roadmap

**Restock 1.0 is out** (1.1.0 now). Versions 0.20.0 to 0.21.1 were release candidates, and every version before 0.20.0 a beta, as the Releases page labels them. From here there are no dates and no version numbers for what's next: each feature comes out when it's ready, and fixes come out in small updates in between, as soon as they're done. Found something? [Report a problem](../../issues/new/choose).

**✅ Out now**
- **Your own Restock server, as the house:** name it, add phones from its web page, and each phone chooses what it shares. It syncs around the clock, runs Home Assistant for everyone, and keeps each phone's backup.
- **Restock on iPhone and iPad:** one app for both, with the same screens as Android (installed from a computer for now).
- **Shop data on the server:** how much of each kind, exports, backups, how long it's kept, and deleting. Spending and price charts are in Shop data on each phone.
- **Server admin on an admin phone,** and a yes on that phone for risky changes on the server's page.
- **The General list, Undo and Save settings.**
- **Shared prices** (day-one verdicts, and phones sharing the shop prices they read) and **Shop data** on the phone.
- **Your shopping list in Home Assistant, both ways** (add by voice with Assist). See [Home Assistant](#home-assistant).
- **My catalogue, Shop around**, household-wide settings, a household recovery key, backup passwords, 12 months of price history, and a full security and privacy review.

**🛠️ Still to come** (in no particular order)
- **Permission from the price-history sources,** and a final read-through of the privacy policy.
- **The main F-Droid repository,** built by F-Droid from the source, alongside GitHub and Obtainium.
- **Running low** suggestions, **spending from receipts**, widgets on iPhone and iPad, and the extra shops and tabs **out of beta**: see [Coming soon](#coming-soon).
- **Google Drive and other big-name drives,** if people want them.
- **Google Play and the App Store.**
- **Polish:** the last fixes and adjustments testers ask for.

Restock stays focused on saving money on what you buy. Bigger ideas, like full budgeting, will be separate apps that work with it.

## Coming soon

These are planned, and each has its own page in the app under **Settings → About → Coming soon**. Want one sooner, or have a better idea? Say so in [Discussions → Ideas](../../discussions/categories/ideas).

### Running low
**Inventory** (Settings → Inventory) already keeps how much of each thing you have. Coming: Restock learns how fast you get through each one and suggests putting it on your list before you run out, timed with a good price: *"You're nearly out of coffee, and it's half price at Coles this week."*

### Spending from receipts
Spending is here now: **Settings → Shop data** on the phone (and **Shop data** on the server's page) shows what you spent each month, where you shop and what you saved on specials, from what you tick off. Still to come, when reading receipts is better: a switch to use your receipts for spending instead. Full budgeting is planned as a separate app, so this stays light.

### Widgets on iPhone and iPad
The same three widgets Android has (Deals, Shopping list and Quick actions), on an iPhone or iPad's home screen.

### The App Store and Google Play
Restock in the official stores, so it installs and updates the usual way. The store versions are built with every release: [what's left](docs/STORES.md).

### Shared prices
It's here now. Every price Restock sees can help everyone else: with **Shared prices** on (the default), a new item arrives with months of history, so you know straight away whether its "special" is real, and your phone shares the shelf prices it reads in return.

- **Only prices and products:** each product's shop, name, brand, size and barcode, and its prices by day (the shelf price, any special or multi-buy, the date).
- **Never anything personal:** who you are, your loyalty or gift cards, your branch or location, your pantry, your shopping list or what you ticked off, your receipts, or prices you typed in. No account. The words you search are never sent either, but the products a search showed are (that's how their prices get shared), and those can hint at what was searched. (A random number for each install goes with the prices, only to tell phones apart and limit how much one sends. From 0.21.1 it's a different number from the one feedback uses, so the two can't be matched up.)
- **Public and free:** the shared history is on GitHub in [restock-prices](https://github.com/plentysoftware/restock-prices), for anyone to use. It will never be sold.
- **Your choice:** turn it off in Settings → Privacy and sharing. A Restock server sends nothing.

An idea for later: Restock servers sharing prices with each other directly.

### The main F-Droid repository
Restock in the main [F-Droid](https://f-droid.org) repository, built by F-Droid from the source. Until then, [Restock's own F-Droid repo](https://restock.plentysoftware.org/) has every release.

## How it works

Restock is a [Capacitor](https://capacitorjs.com) app: React and TypeScript for the screens, SQLite on the phone for storage, and native Android (Java) for background price checks, recall checks, widgets and notifications. It reads each shop's own public website data from the phone, one request at a time, and only for the items people track.

```
src/
  lib/          database, the verdict engine, notifications, backups, receipts, recalls, barcode lookup, undo
  stores/       the shop connections (Woolworths, Coles, Aldi, Endeavour, the general shop-website reader) and result ranking
  ui/           screens and components
  server-mode/  the Restock server's web page, which looks after the server (its phones, data and settings)
  server-core/  what the server runs from this repo: the merge engine
  shops.ts      every shop, which tab it's on and how it's reached
android/app/src/main/java/org/plentysoftware/restock/
                background checks, the SQLite bridge, recalls, widgets, local sync (Sync*.java),
                and Java twins of the verdict and shop code
tools/          search test tools for a computer (see tools/README.md), and the sync scenarios
docs/           screenshots, the F-Droid recipe, the release guide, the stores (STORES.md), the server's protocol and design
```

**Local sync**, briefly: every change to a synced table is logged in the phone's database with a time and the phone it came from. Phones find each other on the Wi-Fi with Android's network service discovery (under a random name and a tag that changes every day, so a phone can't be followed from place to place), swap whatever the other hasn't seen over a direct connection encrypted with AES-256-GCM, and the later change wins; ticks and amounts are merged separately, and a delete wins over an edit that didn't know about it. The household key is made on the owner phone and handed over only through a one-time, 10-minute pairing code, with a fresh key exchange (ECDH) so even someone who saw the code can't read the hand-over; removing a phone changes the key. Changes only the owner may make are signed by the owner phone, and each phone checks the signature. Folder and WebDAV sync use the same sealed format, one file per phone, through Restock's own small WebDAV client (https only, except for servers at home or on Tailscale). The household's keys and any drive password are sealed with a key in Android's Keystore. `tools/sync-test` runs whole households of phones through the real Java code.

**Restock server**, briefly: a small Node server ([plentysoftware/restock-server](https://github.com/plentysoftware/restock-server)) that owns the household. Phones exchange the same sealed one-file-per-phone format as folder sync, so traffic is encrypted even over plain http; each phone joins with a one-time code and signs every request with its own ECDSA key. The server holds the household's key, merges every file into its own SQLite database with the same TypeScript merge rules the web app uses (checked against the Java code in `tools/sync-test`), and writes its own file as one more member of the household. It never contacts the shops. The protocol is in [docs/server-protocol.md](docs/server-protocol.md), the design in [docs/server-v3-design.md](docs/server-v3-design.md).

**Restock's own F-Droid repo** is built by a GitHub Action ([`fdroid-repo.yml`](.github/workflows/fdroid-repo.yml)) from each release's APK and published on GitHub Pages.

`npm test` runs the unit tests. The Java background code mirrors parts of the TypeScript (`Deals.java` ↔ `verdict.ts`, `StoreClient.java` ↔ `src/stores/`, `Shops.java` ↔ `shops.ts`), so change both together. More in [CONTRIBUTING.md](CONTRIBUTING.md).

Shops change their websites without notice, so connections break from time to time. That's normal, and exactly what the **Shop stopped working** issue is for.

## More

| | |
|---|---|
| [BUILD.md](BUILD.md) | Build the APK yourself on Linux, macOS or Windows |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Report problems, suggest ideas, send code |
| [PRIVACY.md](PRIVACY.md) | The full privacy policy (the same one the app shows) |
| [DISCLAIMER.md](DISCLAIMER.md) | The fine print |
| [SECURITY.md](SECURITY.md) | Report a security problem privately |
| [docs/RELEASING.md](docs/RELEASING.md) | How official releases are made and signed |
| [tools/README.md](tools/README.md) | Search test tools for a computer |
| [Restock server](https://github.com/plentysoftware/restock-server) | Your own server: sync around the clock, Home Assistant and each phone's backup |
| [Releases](../../releases) | Every version, with what changed |
| [Discussions](../../discussions) | Ideas, questions and help |

## Licence

Restock is free software under the **[GNU General Public License v3.0](LICENSE)**. You can use it, study it, change it and share it. If you share a changed version, it has to stay open source under the same licence, and you need to say what you changed.

The licence covers the code, not the name or logo. **If you publish your own version, please give it a different name and icon**, so nobody mistakes it for the official Restock.

## Fine print

Restock isn't connected with, endorsed by or paid by any supermarket, bottle shop, chemist or government agency. Prices can be wrong or out of date. Recall alerts are a helpful extra, not an official alert service. The app comes with no warranty. See [DISCLAIMER.md](DISCLAIMER.md).

## Thanks

[Open Food Facts](https://world.openfoodfacts.org) (product data, ODbL) ·
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (shop locations, ODbL) ·
[zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) (barcode scanning) ·
[PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), [OnnxOCR](https://github.com/jingsongliujing/OnnxOCR), [ONNX Runtime](https://github.com/microsoft/onnxruntime) and [paddleocr.js](https://github.com/x3zvawq/paddleocr.js) (reading receipts and packs) · [MapLibre](https://maplibre.org) and [OpenFreeMap](https://openfreemap.org) (the shop map) ·
[sql.js](https://github.com/sql-js/sql.js) ·
[Capacitor](https://capacitorjs.com) ·
[hotprices-au](https://github.com/Javex/hotprices-au) (used by the restock-prices collector) ·
Food Standards Australia New Zealand, Product Safety Australia and the TGA for publishing recalls openly.

<p align="center"><sub>Made in Australia, for Australian shoppers.</sub></p>
