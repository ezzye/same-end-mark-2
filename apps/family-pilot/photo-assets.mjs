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
// The installable app and the notification worker (ADR-123). Pinned like every other page asset, so a change to
// either file is a deliberate change here too: run `node scripts/pin-app-assets.mjs` after editing one.
export const APP_ASSETS = Object.freeze({
  '/app.webmanifest': Object.freeze({ bytes: 481, sha256: '76f968edefcdc2c6d9018b64b4b6988f0c0346f584215a721d3b238e36bbb3a7', mime: 'application/manifest+json' }),
  '/icons/app-180.png': Object.freeze({ bytes: 5448, sha256: '1805a8925696090f6c861479d04469655e9e0d0f5f9a2e82708603e918238a89', mime: 'image/png' }),
  '/icons/app-192.png': Object.freeze({ bytes: 5688, sha256: '059c5ac8c4de07afd356892fbaa9da23a717c97ca1f5eac09da559a512d50bbf', mime: 'image/png' }),
  '/icons/app-512.png': Object.freeze({ bytes: 16059, sha256: 'ea8f1bfecb7fa2eecdc042289fee8aeb194f030f0bb0051effc306e07bc0e5b6', mime: 'image/png' }),
  '/notify/sw.js': Object.freeze({ bytes: 3128, sha256: 'bf0787fe9159bfbd1bc275dc753afef2dc3ee4118cc8bb1cd3625811ee1ce697', mime: 'text/javascript; charset=utf-8' }),
});
// Every static application asset the page may request besides "/" and app.js.
export const PAGE_ASSETS = Object.freeze({
  ...FONT_ASSETS, ...PHOTO_ASSETS, ...APP_ASSETS,
  '/favicon.ico': Object.freeze({ bytes: 5250, sha256: '8fd003b469e0e3831132761ba4e4d221eae9a0cf235dfb01d43ecd7509f71fbe', mime: 'image/x-icon' }),
});
