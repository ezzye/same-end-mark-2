import {openRoomSettings} from './room-settings-browser-controls.mjs';

export async function startAutomaticClipCapture(host, sourceNote) {
  await openRoomSettings(host);
  await host.locator('#moments-source-note').fill(sourceNote);
  await host.bringToFront();
  await host.locator('#moments-start').click();
  await host.getByRole('button', {name:'Stop sharing', exact:true}).waitFor({timeout:30000});
}

export async function waitForAutomaticClip(page, sourceNote) {
  const card = page.locator('#room-timeline > li[data-entry-type="clip"]').filter({hasText:sourceNote}).first();
  // Quiet sources wait for the ordinary two-minute baseline.
  await card.waitFor({timeout:160000});
  return card;
}

export async function stopAutomaticClipCapture(host) {
  await host.locator('#moments-stop-global').click();
  await host.locator('#moments-stop-global').waitFor({state:'hidden'});
}

export async function disableAutomaticClipEnrichment(host, {sampledCaptions = false} = {}) {
  await openRoomSettings(host, '#clip-ai-options');
  for (const id of ['transcript-opt-in', 'commentary-opt-in', 'screen-reading-opt-in']) {
    await host.locator('#'+id).uncheck();
  }
  await host.locator('#clip-caption-opt-in').setChecked(sampledCaptions);
}
