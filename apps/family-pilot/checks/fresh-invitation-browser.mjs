// Obtain the link a person actually hands over using the ordinary room controls.
// Clipboard/share are captured locally so the test never changes the system clipboard
// or opens an OS share sheet. Admission still goes through the real coordinator.
export async function freshInvitation(page, {share = false, legacyCast = false, timeout = 20000} = {}) {
  await page.evaluate(() => {
    window.__fixtureInvitation = '';
    window.__fixtureInviteDescriptors = {
      clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard'),
      share: Object.getOwnPropertyDescriptor(navigator, 'share'),
    };
    Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText:async text => {window.__fixtureInvitation = text;}}});
    Object.defineProperty(navigator, 'share', {configurable:true, value:async data => {window.__fixtureInvitation = data.url;}});
  });
  try {
    let control = page.locator(share ? '#unified-invite-share' : '#unified-invite-copy');
    if (legacyCast && !share && !await control.isVisible()) {
      // Synthetic media uses the legacy cast view. Its original Copy button is inside Room settings.
      const settings = page.locator('body.legacy-room #room-controls');
      if (!await settings.evaluate(element => element.open)) await settings.locator(':scope > summary').click({timeout});
      control = settings.locator('#copy');
    }
    await control.click({timeout});
    await page.waitForFunction(() => !!window.__fixtureInvitation, null, {timeout});
    const link = await page.evaluate(() => window.__fixtureInvitation);
    const url = new URL(link);
    if (!url.hash || url.origin !== new URL(page.url()).origin) throw Error('Room control did not provide a local invitation');
    return link;
  } finally {
    await page.evaluate(() => {
      for (const key of ['clipboard','share']) {
        const descriptor = window.__fixtureInviteDescriptors?.[key];
        if (descriptor) Object.defineProperty(navigator,key,descriptor);
        else delete navigator[key];
      }
      delete window.__fixtureInvitation;
      delete window.__fixtureInviteDescriptors;
    }).catch(()=>{});
  }
}
