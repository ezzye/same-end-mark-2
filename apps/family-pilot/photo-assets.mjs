// Pinned photographs for the invitation entry and the on-air panel (ADR-042).
// Legacy event photographs from Unsplash, used under the
// Unsplash License, plus original listening-room artwork; credits in assets/photos/CREDITS.md. The page's
// Content-Security-Policy allows images only from its own origin (plus data:
// and blob: for room pictures), so these are served beside app.js. They are
// application assets: no room media is ever served over HTTP.
import {FONT_ASSETS} from './font-assets.mjs';
export const PHOTO_ASSETS = Object.freeze({
  '/photos/listening-room-1600.webp': Object.freeze({ bytes: 45894, sha256: 'b11b4ce166e1fa73ab5a33a9739a7e4dc67666f98073754ba30181fd350f5f0e', mime: 'image/webp' }),
  '/photos/listening-room-960.webp': Object.freeze({ bytes: 12016, sha256: 'a095e376f5c3282e7169a7213a181cc0f89dedbe64b0b84616b245ad689fc805', mime: 'image/webp' }),
  '/photos/behind-the-crowd-1600.webp': Object.freeze({ bytes: 140018, sha256: '690cfeb10742be74e71cb31133054c6a50a5d4f049fc9b19870a89feae7597b3', mime: 'image/webp' }),
  '/photos/behind-the-crowd-960.webp': Object.freeze({ bytes: 70046, sha256: '2592eb9fd6486405c083761e7b31ce01f79fc3412ccd597cc5bb7bf984767b7c', mime: 'image/webp' }),
  '/photos/floodlit-stadium-1600.webp': Object.freeze({ bytes: 202756, sha256: 'af303032dcef5e723bd7b4111577b9101ece5c5236e01b3b70567f5e80650520', mime: 'image/webp' }),
  '/photos/floodlit-stadium-960.webp': Object.freeze({ bytes: 89286, sha256: '5f79a83802a817297731fee2052846b7b0d3c12042ccf94883db97022ad63bc3', mime: 'image/webp' }),
  '/photos/supporters-flags-1600.webp': Object.freeze({ bytes: 64410, sha256: '9f8fbd36467998e7bac7f899452d8d8cebb8b52e1f63a160a778246f600968a0', mime: 'image/webp' }),
  '/photos/supporters-flags-960.webp': Object.freeze({ bytes: 32858, sha256: '45d96389299be8ae42ccfa61a141bcb9603cc6a2676420c655f398e390dbcea5', mime: 'image/webp' })
});
// Every static application asset the page may request besides "/" and app.js.
export const PAGE_ASSETS = Object.freeze({
  ...FONT_ASSETS, ...PHOTO_ASSETS,
  '/favicon.ico': Object.freeze({ bytes: 5250, sha256: '8fd003b469e0e3831132761ba4e4d221eae9a0cf235dfb01d43ecd7509f71fbe', mime: 'image/x-icon' }),
});
