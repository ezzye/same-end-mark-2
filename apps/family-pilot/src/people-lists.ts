import type {KnownPerson, PeopleList} from './follow-store';

export const peopleListsCopy = {
  unnamed: 'Someone without a nickname',
  action: {followers: 'Remove', following: 'Unfollow', blocked: 'Unblock'},
  about: (list:PeopleList, name:string) => ({followers: `Remove ${name}`, following: `Unfollow ${name}`, blocked: `Unblock ${name}`})[list],
} as const;

type Lists = {list(list:PeopleList):KnownPerson[]; remove(list:PeopleList, key:string):Promise<boolean>};
type Section = {section:HTMLElement; list:HTMLElement};

/** Who follows you, whom you follow and whom you have blocked, each with the one thing you can do about them. */
export function createPeopleLists(store:Lists, sections:Record<PeopleList, Section>, report?:(person:KnownPerson) => void, canReport:() => boolean = () => true, followerRemoved:()=>void = () => {}) {
  let shown = '';
  function render() {
    const all = (Object.keys(sections) as PeopleList[]).map(list => [list, store.list(list)] as const);
    const signature = JSON.stringify([all,canReport()]);
    if (signature === shown) return;
    shown = signature;
    for (const [list, people] of all) {
      const {section, list:target} = sections[list];
      section.hidden = !people.length;
      target.replaceChildren?.(...people.map(person => {
        const item = document.createElement('li'), name = document.createElement('span'), button = document.createElement('button');
        name.textContent = person.nickname || peopleListsCopy.unnamed;
        button.type = 'button';
        button.className = 'secondary';
        button.textContent = peopleListsCopy.action[list];
        button.setAttribute('aria-label', peopleListsCopy.about(list, name.textContent));
        const status = document.createElement('span');
        status.setAttribute('role', 'status');
        status.hidden = true;
        button.onclick = async () => {
          button.disabled = true;
          if (await store.remove(list, person.key)) { if(list==='followers')followerRemoved(); render(); }
          else {
            status.textContent = 'Could not save this change. Try again.';
            status.hidden = false;
            button.disabled = false;
          }
        };
        item.append(name, button, status);
        if (report && canReport()) {
          const tell = document.createElement('button');
          tell.type = 'button';
          tell.className = 'card-report';
          tell.textContent = 'Report';
          tell.setAttribute('aria-label', `Report ${name.textContent}`);
          tell.onclick = () => report(person);
          item.append(tell);
        }
        return item;
      }));
    }
  }
  render();
  return {render};
}
