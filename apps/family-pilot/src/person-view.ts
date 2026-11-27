import type {Person} from './person-store';
import {cleanNickname} from './person-store';

export const personCopy = {
  named: (nickname:string) => `You are ${nickname}.`,
  unnamed: 'You have not picked a nickname.',
  change: 'Change',
  pick: 'Pick a nickname',
  needed: 'Pick a nickname to post. Any nickname will do.',
  automated: 'Automated check',
} as const;

type PersonViewOptions = {
  store: {load():Promise<Person>; rename(nickname:unknown):Promise<Person>};
  /** The nickname field in the composer and the label that wraps it. Shown only until a nickname is saved. */
  composerInput: HTMLInputElement;
  composerField: HTMLElement;
  line: HTMLElement;
  renameButton: HTMLButtonElement;
  form: HTMLFormElement;
  input: HTMLInputElement;
  /** True in a browser driven by a test or a script, which posts under a fixed name and is never asked. */
  automated?(): boolean;
};

/** Asks for a nickname once, where the person first posts, and lets them change it under People. */
export function createPersonView(options:PersonViewOptions) {
  const {store, composerInput, composerField, line, renameButton, form, input} = options;
  const automated = options.automated ?? (() => globalThis.navigator?.webdriver === true);
  let nickname = '';
  let revision = 0;

  function apply(person:Person) {
    nickname = person.nickname;
    composerInput.value = nickname;
    composerField.hidden = !!nickname;
    if (nickname) composerInput.removeAttribute?.('aria-invalid');
    line.textContent = nickname ? personCopy.named(nickname) : personCopy.unnamed;
    renameButton.textContent = nickname ? personCopy.change : personCopy.pick;
  }
  async function save(value:unknown) {
    const mine = ++revision;
    const person = await store.rename(value);
    if (mine === revision) apply(person);
  }

  renameButton.onclick = () => {
    input.value = nickname;
    form.hidden = false;
    renameButton.hidden = true;
    input.focus?.();
  };
  form.onsubmit = event => {
    event.preventDefault?.();
    form.hidden = true;
    renameButton.hidden = false;
    void save(input.value);
  };
  apply({nickname});
  const mine = revision;
  void store.load().then(person => { if (mine === revision) apply(person); });

  return {
    nickname: () => nickname,
    /** The name to post under: the nickname typed or saved. Empty means the person has to be asked first. */
    postingAs: () => cleanNickname(composerInput.value) || (automated() ? personCopy.automated : ''),
    /** After a post goes out under the name typed in the composer, that name becomes the nickname. */
    used(name:unknown) {
      const typed = cleanNickname(composerInput.value);
      if (typed && typed === cleanNickname(name) && !nickname) void save(typed);
    },
    /** A name given in a form, such as a request to join, becomes the nickname if none was saved. */
    chose(name:unknown) {
      const given = cleanNickname(name);
      if (given && !nickname) void save(given);
    },
    /** Shows the question and puts the cursor in it. */
    ask() {
      composerField.hidden = false;
      composerInput.setAttribute?.('aria-invalid', 'true');
      composerInput.focus?.();
    },
    /** Puts the composer back to the saved nickname, for example after leaving a room. */
    reset() { composerInput.value = nickname; },
  };
}
