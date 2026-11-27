// Pick a nickname through the same composer field a new visitor uses.
export async function chooseTestNickname(page, nickname = 'Test participant') {
  const field = page.locator('#chat-name');
  if (await field.isVisible() && !(await field.inputValue()).trim()) {
    await field.fill(nickname);
  }
}

export async function clickChatPost(page) {
  await chooseTestNickname(page);
  await page.locator('#chat-send').click();
}
