import type {Person} from './person-store';
import {cleanNickname} from './person-store';

export const personCopy = {
  named: (nickname:string) => `You are ${nickname}.`,
  unnamed: 'You have not picked a nickname.',
  change: 'Change',
  pick: 'Pick a nickname',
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
};

/** Asks for a nickname once, where the person first posts, and lets them change it under People. */
export function createPersonView(options:PersonViewOptions) {
  const {store, composerInput, composerField, line, renameButton, form, input} = options;
  let nickname = '';
  let revision = 0;

  function apply(person:Person) {
    nickname = person.nickname;
    composerInput.value = nickname;
    composerField.hidden = !!nickname;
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
    /** The name to post under: what is typed in the composer, or the saved nickname. */
    postingAs: () => cleanNickname(composerInput.value),
    /** After a post or a request goes out under a name, that name becomes the nickname if none was saved. */
    used(name:unknown) {
      const typed = cleanNickname(name);
      if (typed && !nickname) void save(typed);
    },
    /** Puts the composer back to the saved nickname, for example after leaving a room. */
    reset() { composerInput.value = nickname; },
  };
}
