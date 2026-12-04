import { useLatest } from './useLatest';
import { isLite } from '../lib/simple';
import { noteSpeed } from '../lib/speedLog';
import { poke } from '../lib/live';
import { waitingReport } from '../lib/waiting';
import { useNow } from './useNow';
import { wasSince } from '../lib/wasSince';
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { nameHasSize } from '../lib/naming';
import { formatUnitPrice, money, tidySize, tidyUnitText } from '../lib/units';
import { fetchDetails, type ProductDetails } from '../stores/details';
import { promoLabel } from '../stores/http';
import { bothPrices, describe, productQty, type Option } from '../lib/verdict';
import { sizeLabel } from '../lib/unitPrice';
import { chainName, stockAtBranch, type Chain, type PriceReading } from '../types';
import { cachedSettings } from '../lib/db';
import { confirmAction } from '../lib/confirm';
import { onSectionIcons, shopColor } from '../shops';
import { useNav } from './nav';

// ---------- icons (inline stroke SVG) ----------

const paths: Record<string, ReactNode> = {
  home: <path d="M3 10l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  // 0.10.2: shopping mode's aisle order flip (1 to 50, 50 to 1).
  sort: <path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" />,
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  // 0.10.4: Unblock a shop (an open padlock).
  unlock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 7.5-2" />
    </>
  ),
  folder: <path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  // 0.9.4: a home server, and phones on the Wi-Fi (Sync and backups).
  server: <path d="M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM7 7.5h.01M7 16.5h.01" />,
  wifi: <path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5h.01" />,
  pantry: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M4 9h16M4 15h16" />
    </>
  ),
  keg: (
    <>
      <rect x="5" y="5" width="14" height="16" rx="3" />
      <path d="M5 10h14M5 16h14M10 5V3h4v2" />
    </>
  ),
  // A green cross on a rounded square: always green, so it reads as "pharmacy" at a glance.
  pharmacy: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" fill="var(--pharm)" stroke="none" />
      <path d="M12 7.5v9M7.5 12h9" stroke="#fff" strokeWidth="2.6" />
    </>
  ),
  // 0.10.3: the Baby tab (a baby bottle) and the Pets tab (a paw), and More on the bottom bar (moretabs: a grid of four).
  baby: (
    <>
      <path d="M10 2h4v3h-4z" />
      <path d="M9 5h6l1 3v11a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3V8z" />
      <path d="M8 12h3M8 16h3" />
    </>
  ),
  pets: (
    <>
      <circle cx="7" cy="9" r="1.8" />
      <circle cx="11" cy="5.5" r="1.8" />
      <circle cx="16" cy="6.5" r="1.8" />
      <circle cx="19" cy="11" r="1.8" />
      <path d="M8.5 17.5c0-3 2-5.5 4.5-5.5s4.5 2.5 4.5 5c0 2-1.5 3-3 3-1 0-1.5-.6-2.5-.6s-1.6.6-2.5.6c-.6 0-1-.2-1-2.5z" />
    </>
  ),
  moretabs: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
    </>
  ),
  // 0.9.5: the General list (a shopping bag, in plain strokes).
  general: (
    <>
      <path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
    </>
  ),
  scan: <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M11 8v8M15 8v8" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  back: <path d="M15 18l-6-6 6-6" />,
  chevron: <path d="M9 18l6-6-6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  refresh: <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </>
  ),
  trash: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />,
  card: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18" />
    </>
  ),
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  box: <path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" />,
  swap: <path d="M7 7h11l-3-3M17 17H6l3 3" />,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  up: <path d="M18 15l-6-6-6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  pencil: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z" />,
  torch: <path d="M8 2h8v4l-2 4v12h-4V10L8 6zM8 6h8M12 13v2" />,
  pin: (
    <>
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  cart: (
    <>
      <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" />
      <circle cx="10" cy="20.5" r="1" />
      <circle cx="17" cy="20.5" r="1" />
    </>
  ),
  cartCheck: (
    <>
      <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" />
      <circle cx="10" cy="20.5" r="1" />
      <circle cx="17" cy="20.5" r="1" />
      <path d="M10 11.5l2 2 4-4" />
    </>
  ),
  cartPlus: (
    <>
      <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" />
      <circle cx="10" cy="20.5" r="1" />
      <circle cx="17" cy="20.5" r="1" />
      <path d="M13 9v5M10.5 11.5h5" />
    </>
  ),
  book: <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7M8 11h5" />,
  // 0.12.2: a plain shopfront (Your shops): no shop's own logo is ever drawn
  shop: <path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M10 20v-6h4v6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  phone: <path d="M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM11 18.5h2" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5h.01" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" />
    </>
  ),
  tag: <path d="M3 12V4h8l10 10-8 8L3 12zM7.5 8.5h0" />,
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="M21 17l-5-5-9 8" />
    </>
  ),
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  sliders: <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  // 0.20.0: online only (a globe).
  online: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3" />
    </>
  ),
  shield: <path d="M12 3l8 3v6c0 5-3.4 8.2-8 9-4.6-.8-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5" />,
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" />,
  download: <path d="M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />,
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.4-1-1.6-1-3 0-1 .8-2 2-2h2a4 4 0 0 0 4-4c0-3.9-4-7-9-7z" />
      <circle cx="7.5" cy="11" r="1.2" />
      <circle cx="10" cy="7" r="1.2" />
      <circle cx="15" cy="7.5" r="1.2" />
    </>
  ),
  access: (
    <>
      <circle cx="12" cy="4.5" r="1.8" />
      <path d="M4 8.5l8 1.5 8-1.5M12 10v5M12 15l-3.5 6M12 15l3.5 6" />
    </>
  ),
  share: (
    <>
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="19" r="2.5" />
      <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
    </>
  ),
  alert: <path d="M12 3l10 18H2zM12 10v5M12 18h.01" />,
  bug: <path d="M8 8a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zM4 10h4M16 10h4M4 16h4M16 16h4M9 4l1.5 2M15 4l-1.5 2" />,
  flame: <path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 0 2 1 3 2 3 0-3-1-5.5.5-8z" />,
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
};

/**
 * 0.10.7: the icon pack for custom sections (shops.ts PACK_ICON_IDS), drawn like the rest: 24 × 24,
 * round 2 px lines in the text colour, so they sit with Keg, Health and the others.
 */
const PACK_ICONS: Record<string, ReactNode> = {
  bottle: paths.baby,
  paw: paths.pets,
  car: (
    <>
      <path d="M3 16v-3l2-5a2 2 0 0 1 1.9-1.4h10.2A2 2 0 0 1 19 8l2 5v3a1 1 0 0 1-1 1h-1M5 17H4a1 1 0 0 1-1-1M3 13h18M9 17h6" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  tools: <path d="M14.5 6.5a4 4 0 0 1-5 5L4 17a1.5 1.5 0 0 0 3 3l5.5-5.5a4 4 0 0 1 5-5l-2.5-2.5zM15 3l2 2-2 2M19 9l2-2M13 17l4 4 3-3-4-4" />,
  papers: <path d="M8 3h8l4 4v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM16 3v4h4M9 11h7M9 15h7M4 7v12a2 2 0 0 0 2 2" />,
  office: <path d="M4 20h16M6 20V9l6-5 6 5v11M10 20v-5h4v5M9 11h.01M15 11h.01" />,
  plant: <path d="M12 21v-9M12 12c0-4 3-7 8-7 0 5-3 8-8 7zM12 15c0-3-2.5-5.5-7-5.5 0 4 2.5 6.5 7 5.5zM7 21h10" />,
  roller: <path d="M4 4h14v5H4zM18 6.5h2v5h-8v3M11 14.5h2V21h-2z" />,
  bulb: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.7 1 2.5h6c0-.8.2-1.7 1-2.5A6 6 0 0 0 12 3z" />,
  gift: <path d="M3 9h18v4H3zM5 13h14v8H5zM12 9v12M12 9c-1-3-5-4-5-1.5S10 9 12 9zM12 9c1-3 5-4 5-1.5S14 9 12 9z" />,
  shirt: <path d="M8 3l-5 3 2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0z" />,
  book: <path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zM4 20a2 2 0 0 0 2 1h13v-3M8 7h7" />,
  gamepad: (
    <>
      <path d="M7 8h10a4 4 0 0 1 4 4l-1 5a2.5 2.5 0 0 1-4.5 1L14 16h-4l-1.5 2A2.5 2.5 0 0 1 4 17l-1-5a4 4 0 0 1 4-4zM8 11v3M6.5 12.5h3" />
      <circle cx="15.5" cy="11.5" r=".8" />
      <circle cx="17.5" cy="13.5" r=".8" />
    </>
  ),
  dumbbell: <path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12" />,
  tent: <path d="M12 4L2 20h20L12 4zM12 4v16M9 20l3-5 3 5" />,
  fishing: <path d="M5 21V3l13 4M18 7v8a3 3 0 0 1-6 0v-1M12 14l1.5-1.5" />,
  couch: <path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3zM5 18v2M19 18v2" />,
  phone: <path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2" />,
  spray: <path d="M9 9h6v12H9zM10 9V6h4l3-2M14 6h4M11 4h1M9 14h6" />,
  scissors: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <path d="M8 7.5L20 18M8 16.5L20 6" />
    </>
  ),
  ball: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7l4 3-1.5 4.5h-5L8 10zM12 7V3M16 10l4-1M14.5 14.5l2 3.5M9.5 14.5l-2 3.5M8 10l-4-1" />
    </>
  ),
  coffee: <path d="M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3M12 3v3" />,
  wine: <path d="M8 3h8l-.5 6a3.5 3.5 0 0 1-7 0zM12 12.5V20M8.5 21h7M8.3 7h7.4" />,
  star: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z" />,
  // 0.13.0: Bottle shop's keg and Chemist's green cross are pack icons like the rest
  keg: paths.keg,
  cross: paths.pharmacy,
};

/**
 * The icon a custom section shows (its own pick: a pack icon or an emoji). Set from settings
 * (setSectionIcons), so every <Icon name={section}> follows it.
 */
let sectionIcons: Partial<Record<string, string>> = {};
function setSectionIcons(map: Partial<Record<string, string>>) {
  sectionIcons = map;
}

export function Icon({
  name,
  size = 22,
  fill = 'none',
  stroke = 2,
}: {
  name: keyof typeof paths | string;
  size?: number;
  fill?: string;
  stroke?: number;
}) {
  // 0.10.7: a custom section's own icon: from the pack, or an emoji
  const own = sectionIcons[name];
  if (own && !own.startsWith('pack:'))
    return (
      <span className="emoji-icon" style={{ fontSize: size * 0.9, width: size, height: size }} aria-hidden="true">
        {own}
      </span>
    );
  const drawn = own ? PACK_ICONS[own.slice(5)] : name.startsWith('pack:') ? PACK_ICONS[name.slice(5)] : undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      // 0.10.8: every ⓘ is the same blue, everywhere (styles.css .icon-info)
      className={name === 'info' ? 'icon-info' : undefined}
    >
      {drawn ?? paths[name]}
    </svg>
  );
}

// ---------- small pieces ----------

/**
 * 0.20.3: the card at the top of every Settings page: what the page is, at a glance. An icon tile in
 * the page's colour (or `mark`, such as the logo on About), a line that says what's here, and a
 * smaller one with what it covers. The same on every page, so they read as one set.
 */
export function PageHero({ icon, tone, lead, sub, mark, children, id }: { icon?: string; tone?: string; lead: string; sub?: string; mark?: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <div className="card page-hero" id={id} data-search-hide="1">
      {mark ?? (
        <span className="row-tile page-hero-tile" data-tone={tone ?? 'slate'} aria-hidden="true">
          <Icon name={icon ?? 'info'} size={28} />
        </span>
      )}
      <span className="page-hero-lead">{lead}</span>
      {sub && <span className="small">{sub}</span>}
      {children}
    </div>
  );
}

export function TopBar({ title, right, back = true, tag }: { title: string; right?: ReactNode; back?: boolean; /** 0.11.3: a Beta tag after the title. */ tag?: ReactNode }) {
  const nav = useNav();
  return (
    <div className="topbar">
      {back && (
        <button className="icon-btn" aria-label="Back" onClick={nav.pop}>
          <Icon name="back" size={20} />
        </button>
      )}
      <h1 style={back ? { fontSize: 24 } : undefined}>
        {title}
        {tag ? <> {tag}</> : null}
      </h1>
      {right}
    </div>
  );
}

/**
 * 0.18.1: a screen whose things are still being read: its title and Back straight away, and a loading
 * bar if it takes more than a moment (before, an older iPad showed a black page until it was ready).
 */
export function ScreenWaiting({ title, back = true, name }: { title?: string; back?: boolean; /** 0.18.2: what it's called in Diagnostics → Speed, with no title shown */ name?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 350);
    // 0.18.2: how long it waited, for Diagnostics → Speed (lib/speedLog.ts).
    const t0 = performance.now();
    return () => {
      clearTimeout(t);
      noteSpeed('screen', performance.now() - t0, title || name || 'A page');
    };
  }, [title, name]);
  return (
    <div className="screen" aria-busy="true">
      {(title !== undefined || back) && <TopBar title={title ?? ''} back={back} />}
      {slow && (
        <div style={{ padding: '24px 4px' }} role="status">
          <LoadingBar seconds={3} />
          <span className="small" style={{ display: 'block', textAlign: 'center', marginTop: 8 }}>
            Loading…
          </span>
        </div>
      )}
      {slow && <StillWaiting />}
    </div>
  );
}

/**
 * 0.19.0: a screen that's still loading after a while says what it's waiting for and what went
 * wrong (lib/waiting.ts), with Copy for a report and Try again. Before, it said "Loading…" for as
 * long as it took, even for good.
 */
function StillWaiting() {
  const [lines, setLines] = useState<string[]>();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started >= STILL_MS) setLines(waitingReport());
    }, 1000);
    return () => clearInterval(t);
  }, []);
  if (!lines) return null;
  const text = [`Restock ${__APP_VERSION__} · still loading`, ...lines, ...(lines.length ? [] : ['Nothing is waiting on the database (this screen’s own code may not have loaded).'])].join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // No clipboard here: the words are on the screen to photograph.
    }
  };
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong>This is taking longer than it should</strong>
      <span className="small">Restock keeps trying by itself. If it stays like this, these lines say why: please send them with a report.</span>
      <pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0, userSelect: 'text' }}>
        {text}
      </pre>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn small" style={{ minHeight: 44 }} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button className="btn small" style={{ minHeight: 44 }} onClick={() => poke()}>
          Try again
        </button>
      </div>
    </div>
  );
}
/** How long a screen loads before it says what it's waiting for. */
const STILL_MS = 6000;

/** 0.10.2: shops marked Beta where they're picked or set up (it works the same; it's tested less). 0.10.3: and IGA and the new shops (shops.ts). */
export { BETA_SHOPS } from '../shops';
/** What the Beta means, wherever it's explained (setup, Settings, the tab itself, the web page). */
export const BETA_NOTE =
  "Still being tested: it works the same way as Groceries, it just hasn't been tested as thoroughly yet.";
/**
 * 0.10.12: custom sections are beta as a whole. 0.11.3: said with a Beta tag at the top of every
 * custom tab and its page in Settings as well as where one is made, and in more words.
 */
export const CUSTOM_BETA_NOTE =
  "Custom sections are still being tested. Not every shop has been fully tested, so a search may find nothing, miss products or show a price that's out of date. Check the price at the shop before you rely on it, and tell us what went wrong in Settings → Send feedback.";
export function BetaTag({ compact }: { compact?: boolean }) {
  return (
    <span className={compact ? 'beta-mark' : 'tag beta'} aria-label="(extra, still being tested)">
      Extra
    </span>
  );
}

export function ChainDot({ chain }: { chain: Chain }) {
  return <span className={`dot chain-dot ${chain}`} style={{ background: shopColor(chain) }} aria-hidden="true" />;
}

export function ChainName({ chain }: { chain: Chain }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <ChainDot chain={chain} />
      {chainName(chain)}
    </span>
  );
}

/**
 * The member program behind a shop's member prices (0.9.0, one list for every tag): Flybuys at Coles
 * and the Liquorlands, Everyday Rewards at Woolworths and BWS, My Dan's at Dan Murphy's.
 */
export function memberProgram(chain: string): { name?: string; cls: 'flybuys' | 'everyday' | 'normal' } {
  if (chain === 'coles' || chain.startsWith('liquorland')) return { name: 'Flybuys', cls: 'flybuys' };
  if (chain === 'woolworths' || chain === 'bws') return { name: 'Everyday Rewards', cls: 'everyday' };
  if (chain === 'danmurphys') return { name: "My Dan's", cls: 'normal' };
  return { cls: 'normal' };
}

/**
 * 0.10.9: a special's tag, worded the same on the phone and the web page: "HALF PRICE · SAVE $2.50",
 * "SPECIAL · SAVE $3.30", or "SPECIAL" when the shop doesn't say what it was.
 */
export function specialTag(price: number | undefined, was: number | undefined, half?: boolean): string {
  if (!was || price === undefined || was <= price) return half ? 'HALF PRICE' : 'SPECIAL';
  const save = `SAVE ${money(was - price)}`;
  return half || price <= was / 2 + 0.005 ? `HALF PRICE · ${save}` : `SPECIAL · ${save}`;
}

function MemberTag({ chain }: { chain: Chain }) {
  const { name, cls } = memberProgram(chain);
  return <span className={`tag ${cls}`}>{name ? `MEMBER PRICE · ${name.toUpperCase()}` : 'MEMBER PRICE'}</span>;
}

/**
 * Where stock was checked, for "Out of stock …": "at Coles Kirwan" when your Coles branch is
 * checked (testing), else "online" (the shop's default online store). `long` adds the shop name.
 */
export function stockWhere(chain: string, long = false): string {
  const branch = stockAtBranch(cachedSettings(), chain);
  if (branch) return `at ${branch}`;
  return long ? `online at ${chainName(chain as never)}` : 'online';
}

/**
 * A shop's promo words as a tag ("2 for $12"). 0.12.7: its "Was $5.80 - 01/09/2026" reads "Was $5.80
 * until 1 Sep 2026", easier to see than the grey it was, and red once that date is more than 14 days
 * back (lib/wasSince). The SPECIAL tag beside it is unchanged.
 */
function PromoTag({ promo }: { promo?: string }) {
  const label = promoLabel(promo);
  if (!label) return null;
  const was = wasSince(label);
  if (!was) return <span className="tag normal">{label}</span>;
  return (
    <span className={`tag was-since${was.old ? ' old' : ''}`} title={was.old ? 'This special price has run for more than 14 days.' : undefined}>
      {was.text}
    </span>
  );
}

/**
 * A product's photo: tap it for more info (a bigger photo, ingredients and nutrition). 0.12.7: the ⓘ
 * no longer sits on the photo. Every line has its ⓘ in one place, on the right beside the price
 * (RowInfo), so lines that use this put a RowInfo there too.
 */
export function MoreInfo({ src, name, onOpen }: { src?: string; name: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="thumb-btn"
      aria-label={`More info about ${name}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpen();
      }}
    >
      <Thumb src={src} />
    </button>
  );
}

/**
 * 0.12.5: the blue i on a shopping list line, beside its price (the same i as a pantry row's): it opens
 * the one page with everything about the line. Safe inside a tick-the-row label (shopping mode).
 */
export function RowInfo({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="irow-i row-info"
      aria-label={`About ${name}: details and options`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpen();
      }}
    >
      <Icon name="info" size={24} />
    </button>
  );
}

export function Thumb({ src, icon = 'box' }: { src?: string; icon?: string }) {
  // A shop's picture that won't load shows the plain icon instead of a broken image.
  const [broken, setBroken] = useState<string | undefined>();
  // 0.12.10: some shops' picture servers refuse a request that doesn't say where it came from.
  // The photo is asked for the private way first (nothing said); only if that fails, once more
  // the ordinary way, before the plain icon.
  const [plain, setPlain] = useState<string | undefined>();
  return (
    <div className="thumb">
      {src && broken !== src ? (
        <img
          key={plain === src ? 'plain' : 'private'}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy={plain === src ? 'strict-origin-when-cross-origin' : 'no-referrer'}
          onError={() => (plain === src ? setBroken(src) : setPlain(src))}
        />
      ) : (
        <span style={{ color: 'var(--muted)' }}>
          <Icon name={icon} size={24} />
        </span>
      )}
    </div>
  );
}

// ---------- Android back button ----------
//
// One back press (or Escape) does one thing. App.tsx works through, in order:
//   1. the scanner, if it's open;
//   2. the newest open layer: a Sheet, the confirm dialog, shopping mode (useBackLayer);
//   3. the top screen on the screen stack (nav.pop);
//   4. back handlers (useBackHandler), newest first: for steps that aren't on the screen
//      stack, like first-run setup's welcome → privacy → tiles. Return true if you handled it
//      (went back a step); return false to let the next one, then App, carry on;
//   5. the Home tab, then leaving the app.
// Usage, e.g. in Onboarding:
//   useBackHandler(() => {
//     if (stage === 'privacy') { setStage('welcome'); return true; }
//     return false;
//   });

interface BackEntry {
  fn: () => boolean;
  layer: boolean;
}
const backEntries: BackEntry[] = [];

function useBackEntry(fn: () => boolean, layer: boolean, active: boolean) {
  const ref = useLatest(fn);
  useEffect(() => {
    if (!active) return;
    const entry: BackEntry = { fn: () => ref.current(), layer };
    backEntries.push(entry);
    // Escape (a desktop keyboard) closes only the top layer; the scanner handles its own.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !layer || document.querySelector('.scanner')) return;
      if (backEntries.filter((x) => x.layer).pop() === entry) entry.fn();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = backEntries.indexOf(entry);
      if (i >= 0) backEntries.splice(i, 1);
    };
  }, [layer, active, ref]);
}

/** An overlay (a sheet, shopping mode) that back or Escape closes, but only while it's the top one. */
export function useBackLayer(onClose: () => void, active = true) {
  useBackEntry(
    () => {
      onClose();
      return true;
    },
    true,
    active,
  );
}

/** Handle the back button yourself (see above): return true if handled. The newest handler goes first. */
export function useBackHandler(fn: () => boolean, active = true) {
  useBackEntry(fn, false, active);
}

/** For App: close the newest open layer. False if none is open. */
export function closeTopLayer(): boolean {
  const top = backEntries.filter((x) => x.layer).pop();
  return top ? (top.fn(), true) : false;
}

/** For App: give the back handlers a go, newest first. True once one has handled it. */
export function runBackHandlers(): boolean {
  return backEntries
    .filter((x) => !x.layer)
    .reverse()
    .some((x) => x.fn());
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 0.9.1: the layer on <body> that sheets, the toast and its announcer go in, outside the app's own
 * #root, so the app can be shut off from screen readers while a sheet is open (see Sheet).
 */
export function layerHost(): HTMLElement {
  let el = document.getElementById('layers');
  if (!el) {
    el = document.createElement('div');
    el.id = 'layers';
    document.body.appendChild(el);
  }
  return el;
}

/** Open sheets, oldest first. Only the newest can be reached: the app and any sheets under it are inert. */
const openSheets: HTMLElement[] = [];

function shutOff(el: HTMLElement, off: boolean) {
  el.inert = off;
  if (off) el.setAttribute('aria-hidden', 'true');
  else el.removeAttribute('aria-hidden');
}

function updateBehindSheets() {
  const root = document.getElementById('root');
  if (root) shutOff(root, openSheets.length > 0);
  openSheets.forEach((el, i) => shutOff(el, i < openSheets.length - 1));
}

/**
 * A sheet over the screen (0.9.0: a proper modal dialog for screen readers and keyboards). Focus
 * moves to its title when it opens (unless something in it, like a price box, takes it first), Tab
 * stays inside it, and focus goes back to whatever opened it when it closes. 0.9.1: it's drawn in
 * the layer on <body>, and while it's open the app and any sheet under it are inert and hidden from
 * screen readers.
 */
// 0.10.11: "You haven't saved". A sheet with a form in it (a card being typed, a shop being added)
// says when something's been changed (useSheetGuard), and closing it by X, Back or a tap outside asks
// first. Its own Save and Cancel buttons close it straight away, as they always did.
// The sheet's own way to be told (it answers the way to stop telling it).
const SheetGuard = createContext<((fn: () => boolean) => () => void) | null>(null);
/** Inside a Sheet: while `dirty` is true, closing the sheet without saving asks first. */
export function useSheetGuard(dirty: boolean | (() => boolean)): void {
  const ctx = useContext(SheetGuard);
  const ref = useLatest(dirty);
  useEffect(() => {
    if (!ctx) return;
    return ctx(() => (typeof ref.current === 'function' ? ref.current() : ref.current));
  }, [ctx, ref]);
}

export function Sheet({ title, titleTag, onClose, children, action, unsaved }: { title: string; /** 0.10.12: a small tag beside the title (Beta). */ titleTag?: ReactNode; onClose: () => void; children: ReactNode; /** 0.10.11: something's been changed and not saved: closing by X, Back or a tap outside asks first. */ unsaved?: boolean; /** 0.10.2: a button beside the title (a line's "Add to pantry"). */ action?: ReactNode }) {
  const guard = useRef<(() => boolean) | undefined>(undefined);
  const [tellGuard] = useState(() => (fn: () => boolean) => {
    guard.current = fn;
    return () => {
      if (guard.current === fn) guard.current = undefined;
    };
  });
  const asking = useRef(false);
  const close = useLatest(onClose);
  const unsavedRef = useLatest(unsaved);
  const [dismiss] = useState(() => () => {
    if (!unsavedRef.current && !guard.current?.()) return close.current();
    if (asking.current) return;
    asking.current = true;
    void confirmAction("You haven't saved", { detail: "Leave anyway? What you've changed here won't be kept.", action: 'Leave without saving', danger: true }).then((ok) => {
      asking.current = false;
      if (ok) close.current();
    });
  });
  useBackLayer(dismiss);
  const ref = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  // What had focus before the sheet drew (the button that opened it), so focus can go back there.
  const [opener] = useState(() => (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null));
  useEffect(() => {
    const sheet = ref.current;
    const back = backRef.current;
    if (!sheet || !back) return;
    // 0.9.1: everything behind this sheet (the app, and a sheet it was opened from) is out of reach
    // for screen readers and the keyboard until it closes.
    openSheets.push(back);
    updateBehindSheets();
    if (!sheet.contains(document.activeElement)) sheet.querySelector<HTMLElement>('.sheet-title')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented) return;
      const items = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !items.includes(at as HTMLElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    sheet.addEventListener('keydown', onKey);
    return () => {
      sheet.removeEventListener('keydown', onKey);
      // Let the app (or the sheet underneath) back in first, so focus can go back to the opener.
      const at = openSheets.indexOf(back);
      if (at >= 0) openSheets.splice(at, 1);
      updateBehindSheets();
      // Not back into a text box: that would pop the keyboard up.
      const typing = opener?.matches('textarea, input:not([type="checkbox"]):not([type="radio"])');
      if (opener && opener !== document.body && opener.isConnected && !typing) opener.focus({ preventScroll: true });
    };
  }, [opener]);
  // 0.9.1: drawn in the layer on <body>, not inside whatever screen opened it.
  return createPortal(
    <div ref={backRef} className="sheet-back" onClick={dismiss}>
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="topbar">
          {action ? (
            // The title and its button share the space left of Close, the button going under the
            // title when they don't fit side by side (big text, a long name).
            <div className="sheet-head">
              <h2 className="sheet-title" tabIndex={-1}>
                {title}
              </h2>
              {action}
            </div>
          ) : (
            <h2 className="sheet-title" tabIndex={-1} style={{ flex: 1 }}>
              {title}
              {titleTag}
            </h2>
          )}
          <button className="icon-btn" aria-label="Close" onClick={dismiss}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <SheetGuard.Provider value={tellGuard}>{children}</SheetGuard.Provider>
      </div>
    </div>,
    layerHost(),
  );
}

/**
 * A screen reader announcement area that's always there and shows nothing on screen (0.9.0). Live
 * regions only speak when their text changes, so a toast that appears with its words already in it
 * can go unread; App puts each toast's words in here as well.
 */
export function Announcer({ text }: { text?: string }) {
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {text ?? ''}
    </div>
  );
}

export function timeAgo(iso?: string): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

// ---------- price chart ----------

export function PriceChart({ readings: all, typical }: { readings: PriceReading[]; typical?: number }) {
  const [tapped, setTapped] = useState<number>();
  // 0.18.1: with the Simple design, a run of readings at the same price is drawn as one (the line
  // looks the same; an older phone has far less to draw).
  const readings = isLite() ? all.filter((r, i) => i === 0 || i === all.length - 1 || r.price !== all[i - 1].price || !!r.isSpecial !== !!all[i - 1].isSpecial) : all;
  if (readings.length < 2) {
    return <p className="small">The price history chart appears after a couple of price checks.</p>;
  }
  const W = 340;
  const H = 170;
  const pad = { l: 44, r: 10, t: 12, b: 24 };
  const t0 = Date.parse(readings[0].date);
  const t1 = Date.parse(readings[readings.length - 1].date);
  const prices = readings.map((r) => r.price).concat(typical ? [typical] : []);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  // A flat price gets a sensible band around it (±10%), not labels like $4.97 / $5.01.
  const flat = max - min < 0.05;
  const span = flat ? Math.max(0.2, max * 0.2) : Math.max(0.2, max - min);
  const lo = Math.max(0, flat ? min - span / 2 : min - span * 0.15);
  const hi = flat ? max + span / 2 : max + span * 0.1;
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (p: number) => pad.t + (1 - (p - lo) / Math.max(0.01, hi - lo)) * (H - pad.t - pad.b);
  // Step line: price holds until the next reading.
  let d = '';
  readings.forEach((r, i) => {
    const px = x(Date.parse(r.date));
    const py = y(r.price);
    if (i === 0) d += `M${px},${py}`;
    else d += `H${px}V${py}`;
  });
  const last = readings[readings.length - 1];
  const day = (t: number) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  // Three price gridlines and up to four date ticks.
  const yTicks = [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1];
  const xTicks = [0, 1 / 3, 2 / 3, 1].map((f) => t0 + (t1 - t0) * f);
  const label = `Price history from ${day(t0)} to ${day(t1)}, between ${money(Math.min(...readings.map((r) => r.price)))} and ${money(Math.max(...readings.map((r) => r.price)))}. Tap the chart to see the price on a day.`;
  const sel = tapped !== undefined ? readings[tapped] : undefined;
  const pickAt = (clientX: number, el: SVGSVGElement) => {
    const box = el.getBoundingClientRect();
    const vx = ((clientX - box.left) / box.width) * W;
    let best = 0;
    readings.forEach((r, i) => {
      if (Math.abs(x(Date.parse(r.date)) - vx) < Math.abs(x(Date.parse(readings[best].date)) - vx)) best = i;
    });
    setTapped(best);
  };
  const muted = { fill: 'var(--muted)' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p className="small num" style={{ margin: 0, minHeight: 18 }} aria-live="polite">
        {sel ? (
          <>
            <strong style={{ color: 'var(--ink)' }}>{money(sel.price)}</strong> on {day(Date.parse(sel.date))}
            {sel.isSpecial ? ' · on special' : ''}
            {sel.wasPrice && sel.wasPrice > sel.price ? ` · was ${money(sel.wasPrice)}` : ''}
          </>
        ) : (
          'Tap the chart to see the price on any day.'
        )}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={label}
        style={{ display: 'block', touchAction: 'pan-y' }}
        onClick={(e) => pickAt(e.clientX, e.currentTarget)}
        onTouchMove={(e) => pickAt(e.touches[0].clientX, e.currentTarget)}
      >
        {yTicks.map((p) => (
          <g key={p}>
            <line x1={pad.l} x2={W - pad.r} y1={y(p)} y2={y(p)} style={{ stroke: 'var(--line-soft)' }} />
            <text x={pad.l - 6} y={y(p) + 4} fontSize="11" textAnchor="end" style={muted}>
              {money(p)}
            </text>
          </g>
        ))}
        {xTicks.map((t, i) => (
          <text key={t} x={x(t)} y={H - 6} fontSize="11" textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'} style={muted}>
            {i === 3 ? 'Today' : day(t)}
          </text>
        ))}
        {typical !== undefined && (
          <>
            <line x1={pad.l} x2={W - pad.r} y1={y(typical)} y2={y(typical)} strokeDasharray="4 4" style={{ stroke: 'var(--muted)' }} />
            <text x={W - pad.r} y={y(typical) - 5} fontSize="11" textAnchor="end" style={muted}>
              usual {money(typical)}
            </text>
          </>
        )}
        <path d={d} fill="none" strokeWidth={2.5} strokeLinejoin="round" style={{ stroke: 'var(--green)' }} />
        {readings
          .filter((r) => r.isSpecial)
          .map((r) => (
            <circle key={r.date} cx={x(Date.parse(r.date))} cy={y(r.price)} r={2.5} style={{ fill: 'var(--green)' }} />
          ))}
        <circle cx={x(Date.parse(last.date))} cy={y(last.price)} r={5} style={{ fill: 'var(--green-solid)' }} />
        {sel && (
          <>
            <line
              x1={x(Date.parse(sel.date))}
              x2={x(Date.parse(sel.date))}
              y1={pad.t}
              y2={H - pad.b}
              style={{ stroke: 'var(--ink-2)' }}
              strokeDasharray="2 3"
            />
            <circle cx={x(Date.parse(sel.date))} cy={y(sel.price)} r={6} style={{ fill: 'var(--surface)', stroke: 'var(--ink)' }} strokeWidth={2} />
          </>
        )}
      </svg>
      <p className="small" style={{ margin: 0 }}>
        Dots are specials. The dashed line is the usual price.
      </p>
    </div>
  );
}

/**
 * Less writing on screen: a screen says one short line, and the longer explanation sits behind this
 * small ⓘ, in a sheet. `title` is the sheet's heading (what the explanation is about).
 */
export function More({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="more-i"
        aria-label={`More about: ${title}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon name="info" size={18} />
      </button>
      {open && (
        <Sheet title={title} onClose={() => setOpen(false)}>
          <div className="more-body">{children}</div>
          <button className="btn primary block" onClick={() => setOpen(false)}>
            Done
          </button>
        </Sheet>
      )}
    </>
  );
}

/** A short "how this works" note that opens when tapped. */
/** Where a helper line is cut for Brief: after its first sentence, when the line is long and has more than one. */
export function briefCut(text: string, max = 80): number {
  const t = text.trim();
  if (t.length <= max) return -1;
  const m = /^.{12,}?[.!?](?=\s+["“(]?[A-Z0-9])/.exec(t);
  return m && m[0].length < t.length - 8 ? m[0].length : -1;
}

/**
 * 0.20.3: a helper line that stays short. A long one shows its first sentence, and the ⓘ beside it
 * opens the whole thing; a short one (or one sentence) is shown as it is. Nothing is lost, and every
 * Settings page reads the same way: one line of what it does, the detail one tap away.
 */
export function Brief({ title, children }: { title: string; children: string }) {
  const text = children.trim();
  const cut = briefCut(text);
  if (cut < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, cut)}{' '}
      <More title={title}>
        <p>{text}</p>
      </More>
    </>
  );
}

export function Explain({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="explain" open={open}>
      <summary>
        <Icon name="info" size={18} />
        <span>{title}</span>
      </summary>
      <div className="explain-body">{children}</div>
    </details>
  );
}

/** Bar shown while picking several rows at once. */
export function SelectBar({
  count,
  total,
  onAll,
  onNone,
  onDone,
  children,
}: {
  count: number;
  total: number;
  onAll: () => void;
  onNone: () => void;
  /** 0.10.8: only where the screen has no Done of its own (the Pantry and the list have one at the top). */
  onDone?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="selectbar" role="region" aria-label="Selected items">
      <div className="selectbar-top">
        {/* 0.10.10: says what to do while nothing is ticked (it said "0 selected" over buttons that looked ready) */}
        <strong className="num">{count ? `${count} selected` : 'Tick the ones you want'}</strong>
        <button className="chip" onClick={count === total ? onNone : onAll}>
          {count === total ? 'Select none' : 'Select all'}
        </button>
        <span style={{ flex: 1 }} />
        {onDone && (
          <button className="chip" onClick={onDone}>
            Done
          </button>
        )}
      </div>
      <div className="selectbar-actions">{children}</div>
    </div>
  );
}

/** Light / dark / follow the phone. */
export function ThemePicker({ value, onChange }: { value: 'system' | 'light' | 'dark'; onChange: (v: 'system' | 'light' | 'dark') => void }) {
  const opts = [
    { id: 'system', label: 'System' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ] as const;
  return (
    <div className="seg" role="group" aria-label="Appearance">
      {opts.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// 0.18.3: the logo is in Logo.tsx (the server's web page uses it without the rest of this file).
export { Logo, LogoDrawing } from './Logo';

/**
 * Pull down from the top of a scrolling screen to refresh. Returns the props for the screen
 * element and the indicator to show above its content.
 */
export function usePullToRefresh(onRefresh: () => void, disabled = false, pullText = 'Pull to check prices', letGoText = 'Let go to check prices') {
  const [pull, setPull] = useState(0);
  // Less easy to set off by accident (0.8.8): it only counts once the finger has clearly gone
  // down, not sideways (swiping through cards), and has to go further before letting go does it.
  const start = useRef<{ x: number; y: number; dir?: 'down' | 'other' } | undefined>(undefined);
  const THRESHOLD = 100;
  const DEAD = 14;
  const props = {
    onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => {
      const t = e.touches[0];
      start.current = !disabled && e.currentTarget.scrollTop <= 0 && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : undefined;
    },
    onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => {
      const s0 = start.current;
      if (!s0) return;
      const t = e.touches[0];
      const dx = t.clientX - s0.x;
      const dy = t.clientY - s0.y;
      if (!s0.dir) {
        if (Math.abs(dx) < DEAD && Math.abs(dy) < DEAD) return;
        s0.dir = dy > 0 && dy > Math.abs(dx) * 2 ? 'down' : 'other';
      }
      if (s0.dir !== 'down') return;
      setPull(dy > DEAD ? Math.min(140, (dy - DEAD) * 0.5) : 0);
    },
    onTouchEnd: () => {
      if (pull >= THRESHOLD && start.current?.dir === 'down') onRefresh();
      start.current = undefined;
      setPull(0);
    },
    onTouchCancel: () => {
      start.current = undefined;
      setPull(0);
    },
  };
  const indicator =
    pull > 12 ? (
      <div className="pull" style={{ height: Math.min(pull, 110) }} aria-hidden>
        <Icon name="refresh" size={18} />
        <span>{pull >= THRESHOLD ? letGoText : pullText}</span>
      </div>
    ) : null;
  return { props, indicator };
}

/**
 * A row you can swipe: right for the positive action, left for delete. Taps still work as
 * normal. Vertical scrolling wins over sideways movement, so lists stay easy to scroll.
 */
export function SwipeRow({
  children,
  className,
  style,
  onLeft,
  onRight,
  leftLabel,
  rightLabel,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  onLeft?: () => void;
  onRight?: () => void;
  leftLabel?: string;
  rightLabel?: string;
  disabled?: boolean;
}) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; dir?: 'h' | 'v' } | undefined>(undefined);
  const swiped = useRef(false);
  const TRIGGER = 90;
  // 0.10.7: Accessibility → No swiping: rows stay put (their buttons do the same things)
  if (cachedSettings()?.a11y?.noSwipe) disabled = true;
  const reset = () => {
    start.current = undefined;
    setDx(0);
  };
  return (
    <div className="swipe">
      {dx !== 0 && (
        <div className={`swipe-under ${dx > 0 ? 'right' : 'left'}${Math.abs(dx) >= TRIGGER ? ' armed' : ''}`} aria-hidden>
          <span>{dx > 0 ? rightLabel : leftLabel}</span>
        </div>
      )}
      <div
        className={className}
        style={{ ...style, transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : 'transform 0.18s' }}
        onTouchStart={(e) => {
          if (disabled) return;
          const t = e.touches[0];
          start.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchMove={(e) => {
          const s0 = start.current;
          if (!s0) return;
          const t = e.touches[0];
          const mx = t.clientX - s0.x;
          const my = t.clientY - s0.y;
          if (!s0.dir) {
            if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
            s0.dir = Math.abs(mx) > Math.abs(my) * 1.3 ? 'h' : 'v';
          }
          if (s0.dir !== 'h') return;
          if ((mx > 0 && !onRight) || (mx < 0 && !onLeft)) return;
          const next = Math.max(-140, Math.min(140, mx));
          if (Math.abs(next) >= TRIGGER && Math.abs(dx) < TRIGGER) buzzOnce();
          setDx(next);
        }}
        onTouchEnd={() => {
          const d = dx;
          swiped.current = Math.abs(d) > 8;
          reset();
          if (d >= TRIGGER) onRight?.();
          else if (d <= -TRIGGER) onLeft?.();
        }}
        onTouchCancel={reset}
        onClickCapture={(e) => {
          // A finished swipe shouldn't also count as a tap.
          if (swiped.current) {
            swiped.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
function buzzOnce() {
  try {
    navigator.vibrate?.(12);
  } catch {
    // no vibration
  }
}

export function unitLabel(o?: Option) {
  if (!o || o.unitPrice === undefined) return '';
  return formatUnitPrice(o.unitPrice, productQty(o.product).unit);
}

/** One side of a swap: which product, where, its price and its unit price. */
export function SwapBox({ label, option, hi }: { label: string; option?: Option; hi?: boolean }) {
  return (
    <div className={`stat${hi ? ' hi' : ''}`} style={{ gap: 2 }}>
      <span className="k" style={{ fontWeight: 700 }}>
        {label}
      </span>
      <span className="k two-lines">{option ? describe(option) : 'No price yet'}</span>
      {option && <span className="k">{chainName(option.product.chain)}</span>}
      <span className="v num">{money(option?.price)}</span>
      <span className="k num">{bothPrices(option)}</span>
    </div>
  );
}

// ---------- hold to preview ----------

/**
 * Press and hold (about half a second) to do something else, like showing a product bigger.
 * A normal tap still works, and moving your finger (scrolling) cancels it.
 */
function useLongPress(onLong: () => void, ms = 450) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const fired = useRef(false);
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    start.current = undefined;
  };
  return {
    onTouchStart: (e: React.TouchEvent) => {
      fired.current = false;
      const t = e.touches[0];
      start.current = { x: t.clientX, y: t.clientY };
      timer.current = window.setTimeout(() => {
        fired.current = true;
        try {
          navigator.vibrate?.(20);
        } catch {
          // no vibration
        }
        onLong();
      }, ms);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const s = start.current;
      const t = e.touches[0];
      if (s && (Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10)) cancel();
    },
    onTouchEnd: cancel,
    onTouchCancel: cancel,
    // A fresh mouse press starts clean (after a right-click that never ended in a click).
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button === 0 && !timer.current) fired.current = false;
    },
    // Right-click or a desktop long press.
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (!fired.current) onLong();
      fired.current = true;
    },
    // The tap that ends a long press shouldn't also tick the box or open the page.
    onClickCapture: (e: React.MouseEvent) => {
      if (fired.current) {
        fired.current = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
}

/** Everything the bigger product view can show. Works for search results and saved products. */
export interface PreviewProduct {
  chain: Chain;
  name: string;
  brand?: string;
  size?: string;
  imageUrl?: string;
  storeProductId?: string;
  barcode?: string;
  price?: number;
  wasPrice?: number;
  isSpecial?: boolean;
  memberOnly?: boolean;
  promo?: string;
  unitText?: string;
  /** 0.9.6: the size as Restock reads it ("10 × 375 mL, 3.75 L in total"), when it has worked it out. */
  sizeText?: string;
  inStock?: boolean;
  /** For a pantry item: which role this product plays. */
  role?: 'main' | 'alt';
}

export function previewFromOption(o: Option): PreviewProduct {
  const cur = o.stats.current;
  return {
    chain: o.product.chain,
    name: o.product.name,
    brand: o.product.brand,
    size: o.product.size,
    imageUrl: o.product.imageUrl,
    storeProductId: o.product.storeProductId,
    barcode: o.product.barcode,
    price: o.price,
    wasPrice: cur?.wasPrice,
    isSpecial: cur?.isSpecial,
    memberOnly: cur?.memberOnly,
    promo: cur?.promo,
    unitText: bothPrices(o) || undefined,
    sizeText: o.product.sizing?.size ? sizeLabel(o.product) : undefined,
    inStock: o.product.inStock,
    role: o.role,
  };
}

/** The store's bigger version of a product photo, where its address says how. */
function biggerImage(url: string): string {
  return url
    .replace('/wowproductimages/medium/', '/wowproductimages/large/')
    .replace('/wowproductimages/small/', '/wowproductimages/large/')
    .replace(/([/_=])300(?=[/_.&x]|$)/, '$1900');
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Where to see the product on the store's own website. */
export function storePageUrl(p: PreviewProduct): string | undefined {
  const q = encodeURIComponent([p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? p.brand : '', p.name].filter(Boolean).join(' '));
  if (p.chain === 'woolworths')
    return p.storeProductId
      ? `https://www.woolworths.com.au/shop/productdetails/${p.storeProductId}`
      : `https://www.woolworths.com.au/shop/search/products?searchTerm=${q}`;
  if (p.chain === 'coles') {
    // Coles product pages are /product/<brand-name-size>-<id>.
    if (p.storeProductId) {
      const words = [
        p.brand && !p.name.toLowerCase().startsWith(p.brand.toLowerCase()) ? p.brand : '',
        p.name,
        p.size && !nameHasSize(p.name, p.size) ? p.size : '',
      ];
      return `https://www.coles.com.au/product/${slug(words.filter(Boolean).join(' '))}-${p.storeProductId}`;
    }
    return `https://www.coles.com.au/search/products?q=${q}`;
  }
  if (p.chain === 'aldi') return `https://www.aldi.com.au/results?q=${q}`;
  return undefined;
}

/** A bigger look at one product: photo, full name, size, price and a link to the store's page. */
export function ProductPreview({ product: p, onClose, action }: { product: PreviewProduct; onClose: () => void; action?: ReactNode }) {
  const [src, setSrc] = useState(p.imageUrl ? biggerImage(p.imageUrl) : undefined);
  const page = storePageUrl(p);
  const brandInName = p.brand && p.name.toLowerCase().includes(p.brand.toLowerCase());
  return (
    <Sheet title={chainName(p.chain)} onClose={onClose}>
      <div className="preview-photo">
        {src ? (
          <img
            src={src}
            alt={p.name}
            referrerPolicy="no-referrer"
            // If the bigger photo isn't there, fall back to the one from the search.
            onError={() => setSrc(src !== p.imageUrl ? p.imageUrl : undefined)}
          />
        ) : (
          <span style={{ color: 'var(--muted)' }}>
            <Icon name="box" size={48} />
          </span>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {p.brand && !brandInName && <span className="eyebrow">{p.brand}</span>}
        <span className="title" style={{ fontSize: 17, lineHeight: 1.25 }}>
          {p.name}
        </span>
        <span className="small" style={{ fontSize: 15 }}>
          {[p.sizeText ?? tidySize(p.size, p.name), tidyUnitText(p.unitText)].filter(Boolean).join(' · ')}
        </span>
      </div>
      {p.price !== undefined && (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <span className="num" style={{ fontSize: 24, fontWeight: 700 }}>
            {money(p.price)}
          </span>
          {p.wasPrice && p.wasPrice > p.price && (
            <span className="small num">
              was <span style={{ textDecoration: 'line-through' }}>{money(p.wasPrice)}</span>
            </span>
          )}
        </div>
      )}
      <div className="tags">
        {p.role && <span className={`tag ${p.role === 'alt' ? 'alt' : 'normal'}`}>{p.role === 'alt' ? 'ALSO HAPPY WITH' : 'MY PICK'}</span>}
        {/* A member-only special is still a special (0.9.0): both tags show. */}
        {p.isSpecial && <span className="tag good">SPECIAL</span>}
        <PromoTag promo={p.promo} />
        {p.memberOnly && <MemberTag chain={p.chain} />}
        {p.inStock === false && <span className="tag fake">OUT OF STOCK {stockWhere(p.chain).toUpperCase()}</span>}
      </div>
      {p.barcode && <span className="small num">Barcode {p.barcode}</span>}
      {action}
      <DetailsPanel product={p} />
      {page && (
        <a className="btn" href={page} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
          <Icon name="external" size={18} /> See it on the {chainName(p.chain)} website
        </a>
      )}
    </Sheet>
  );
}

/** Product details (ingredients, allergens, nutrition…), fetched when asked for. */
export function DetailsPanel({ product: p }: { product: PreviewProduct }) {
  const [state, setState] = useState<'idle' | 'loading' | 'none' | ProductDetails>('idle');
  if (state === 'idle') {
    return (
      <button
        className="btn"
        onClick={async () => {
          setState('loading');
          const d = await fetchDetails(p).catch(() => undefined);
          setState(d ?? 'none');
        }}
      >
        <Icon name="info" size={18} /> Product details
      </button>
    );
  }
  if (state === 'loading') return <p className="small">Getting ingredients, allergens and nutrition…</p>;
  if (state === 'none') {
    return (
      <p className="small">No details found for this one. The shop's website (below) has the full ingredients, allergens and nutrition panel.</p>
    );
  }
  const d = state;
  const block = (title: string, text?: string) =>
    text ? (
      <div className="detail-block">
        <div className="title" style={{ fontSize: 15 }}>
          {title}
        </div>
        <p>{text}</p>
      </div>
    ) : null;
  return (
    <div className="details">
      {block('About', d.description)}
      {block('Ingredients', d.ingredients)}
      {block('Allergens', d.allergens)}
      {d.nutrition && (
        <div className="detail-block">
          <div className="title" style={{ fontSize: 15 }}>
            Nutrition
          </div>
          {d.nutrition.note && <p className="small">{d.nutrition.note}</p>}
          <table className="nutrition">
            <thead>
              <tr>
                <th />
                {d.nutrition.header.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.nutrition.rows.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  {r.values.map((v, i) => (
                    <td key={i} className="num">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.important.map((i) => block(i.label, i.text))}
      <p className="small">From {d.source}. Always check the pack, especially for allergies: recipes change.</p>
    </div>
  );
}

/** Wraps a row so pressing and holding it calls onLong (taps still go through). */
export function Hold({ onLong, children }: { onLong: () => void; children: ReactNode }) {
  const press = useLongPress(onLong);
  return (
    <div className="holdable" {...press}>
      {children}
    </div>
  );
}

/**
 * A bar that fills while something slow runs. It can't know the real progress, so it moves
 * quickly at first and slows near the end, reaching about 90% at the usual time. It disappears
 * with the thing it belongs to.
 */
/**
 * A bar that fills over about `seconds` (it never quite gets there). 1.0.3: `since` (ms): when what it
 * shows began, so a bar drawn again (switching tabs) carries on from where it was instead of starting
 * from empty, which made a price check look as if it had started again.
 */
export function LoadingBar({ seconds, since }: { seconds: number; since?: number }) {
  const at = (start: number) => Math.min(0.97, Math.max(0.02, 1 - Math.exp((-2.3 * ((Date.now() - start) / 1000)) / seconds)));
  const [p, setP] = useState(() => (since ? at(since) : 0.02));
  useEffect(() => {
    const start = since ?? Date.now();
    const t = setInterval(() => {
      const s = (Date.now() - start) / 1000;
      setP(Math.min(0.97, 1 - Math.exp((-2.3 * s) / seconds)));
    }, 200);
    return () => clearInterval(t);
  }, [seconds, since]);
  return (
    <div className="loading-bar" role="progressbar" aria-label="Loading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}>
      <span style={{ width: `${Math.round(p * 1000) / 10}%` }} />
    </div>
  );
}

/**
 * When a price was last checked: "checked today", "checked 3 days ago". Amber once it's 3 days or
 * more, so an old price (a shop that's been failing) isn't trusted by mistake.
 */
export function CheckedAgo({ date, source }: { date?: string; source?: string }) {
  const now = useNow(60_000);
  if (!date) return null;
  const days = Math.floor((now - Date.parse(date)) / 86_400_000);
  const word = source === 'manual' ? 'added by hand' : source === 'imported' ? 'imported' : 'checked';
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  const old = days >= 3;
  return (
    <span className={`checked-ago${old ? ' old' : ''}`} title={old ? 'This price may be out of date' : undefined}>
      {word} {when}
    </span>
  );
}

/**
 * 0.10.6: every search box looks the same: a magnifying glass inside it, so it reads as a search
 * box, and an X once something's typed, to empty it in one tap (the focus stays in the box).
 */
export function SearchField({
  value,
  onValue,
  className,
  style,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'className'> & {
  value: string;
  onValue: (v: string) => void;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className={`search-field${className ? ` ${className}` : ''}`} style={style}>
      <Icon name="search" size={18} />
      <input ref={ref} className="input" type="search" value={value} onChange={(e) => onValue(e.target.value)} {...rest} />
      {value && (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear"
          onClick={() => {
            onValue('');
            ref.current?.focus();
          }}
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </span>
  );
}

// 0.10.7: custom sections' icons follow settings (shops.ts applyCustomSections).
onSectionIcons(setSectionIcons);
