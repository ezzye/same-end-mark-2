import assert from 'node:assert/strict';

async function openDetails(page, ...selectors) {
  for (const selector of selectors) {
    const details = page.locator(selector);
    if (await details.getAttribute('open') !== null) continue;
    await details.locator(':scope > summary').click();
    assert.notEqual(await details.getAttribute('open'), null, `${selector} did not open`);
  }
}

export const openJoinSettings = page => openDetails(page, '#welcome .home-invitation details:has(#forwarding)');
export const openRoomSettings = (page, ...sections) => openDetails(page, '#room-controls', ...sections);
export const openViewingSettings = page => openRoomSettings(page, '#room-controls details:has(> #viewing-options)', '#viewing-options');
