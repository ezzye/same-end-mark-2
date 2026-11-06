// Pinned self-hosted typefaces for the card stream (ADR-035). The page's
// Content-Security-Policy allows fonts only from its own origin, so these are
// served beside app.js. Licences: assets/fonts/*-OFL.txt (SIL OFL 1.1).
export const FONT_ASSETS = Object.freeze({
  '/fonts/atkinson-hyperlegible-latin-400-normal.woff2': Object.freeze({ bytes: 17208, sha256: 'd64ba838ef5472bba248620ec4fd8b5aa7cf0db2908e0bb230600caf279ba7bc', mime: 'font/woff2' }),
  '/fonts/atkinson-hyperlegible-latin-400-italic.woff2': Object.freeze({ bytes: 18292, sha256: 'bc8825fd435d4aa8e31449937826d583a7daaae15a83832c91b38375131ebf08', mime: 'font/woff2' }),
  '/fonts/atkinson-hyperlegible-latin-700-normal.woff2': Object.freeze({ bytes: 17524, sha256: '140e2bd25a7315c8a062508391426b0d8c3297400c947b8d847be28f73a199f0', mime: 'font/woff2' }),
  '/fonts/barlow-condensed-latin-700-normal.woff2': Object.freeze({ bytes: 22444, sha256: '3787a5a419171630e6890cfa47c4da067474d005cd0ff8dc11ec090fdc3ee2b8', mime: 'font/woff2' }),
  '/fonts/barlow-condensed-latin-800-normal.woff2': Object.freeze({ bytes: 22464, sha256: '2515494e8cc2ca07c86ea78766cfa104b796aa6ed5d66821c01d51dbb0b52bce', mime: 'font/woff2' })
});
