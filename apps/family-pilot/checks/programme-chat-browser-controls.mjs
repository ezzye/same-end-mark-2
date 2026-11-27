import {clickChatPost} from './test-nickname.mjs';
export async function sendChat(page, text) {
  await page.locator('#chat-text').fill(text);
  await clickChatPost(page);
  await page.waitForFunction(() => document.querySelector('#chat-text').value === '');
}

export async function waitForProgramme(page, title) {
  await page.waitForFunction(
    title => document.querySelector('#room-programme-context')?.textContent.includes(title), title,
  );
}

export function waitForRoomChat(page, text) {
  const posts = page.locator('#room-timeline > li[data-entry-type="text"]');
  return posts.filter({hasText: text}).waitFor({state: 'attached'});
}

export async function postProgramme(page, text, title, query) {
  const response = query && page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === '/api/programme-listing'
      && request.method() === 'POST' && request.postDataJSON().query === query;
  });
  const [lookup] = await Promise.all([response, sendChat(page, text)]);
  if (lookup) await lookup.finished();
  await waitForProgramme(page, title);
  if (lookup?.ok()) await page.locator('#room-programme-context[data-enriched=true]').waitFor();
  return lookup;
}
