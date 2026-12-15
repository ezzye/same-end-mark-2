import {directoryCoverState, type DirectoryCoverState} from './directory-cover-publisher';
import {privatePageLink,directRoomLink} from './public-room-link';
import {checkRoomName,isPlaceholderName} from './room-name';

type Host = {roomId: string; hostToken: string};
type Listing = {title: string; description: string; host: string};
type OwnerProof = {person: string; personSeal: string; personProof: string};
export type DirectoryAvailability = 'host-away' | 'waiting-for-share';
type Visibility = 'checking' | 'off-homepage' | 'join' | 'request' | 'unknown' | DirectoryAvailability;
type LinkSetting = 'checking' | 'enabled' | 'disabled' | 'unknown';
type DirectoryRequest = (body?: object) => Promise<unknown>;

const listingFields = ['title', 'description', 'host'] as const;
const defaultListing: Listing = {title: 'Live room', description: 'Join the conversation.', host: 'Host'};

export function directoryAvailabilityLabel(availability?: DirectoryAvailability) {
  if (availability === 'host-away') return 'The host is away';
  if (availability === 'waiting-for-share') return 'Waiting for screen sharing';
  return '';
}

export function directoryJoinLink(origin: string, room: {roomId: string; share?: unknown; availability?: DirectoryAvailability;pageSource?:string}) {
  if (room.availability || typeof room.share !== 'string') return;
  try { return room.pageSource ? privatePageLink(origin,room.roomId,room.pageSource,room.share) : directRoomLink(origin, room.roomId, room.share); } catch { return; }
}

const visibilityLabel: Record<Visibility, string> = {
  checking: 'Checking homepage visibility…',
  'off-homepage': 'Off the homepage',
  join: 'Listed on the homepage',
  request: 'Listed · people ask to follow',
  'host-away': 'Listed · host away',
  'waiting-for-share': 'Listed · waiting for screen sharing',
  unknown: 'Homepage visibility unknown',
};
const visibilityMessage: Record<Visibility, string> = {
  checking: 'Checking the homepage…',
  'off-homepage': 'This room is off the public list. Your followers can find it on Home.',
  join: 'Listed on the homepage. Anyone can join while you’re here.',
  request: 'Listed on Home. Nobody gets in from Home until you accept them under People.',
  'host-away': 'Listed on the homepage. Visitors can join after you return.',
  'waiting-for-share': 'Listed on the homepage. Visitors can join after you share a tab.',
  unknown: 'Could not confirm homepage visibility. Check again.',
};
const linkLabel: Record<LinkSetting, string> = {
  checking: 'Checking member and post links…',
  enabled: 'Member and post links enabled.',
  disabled: 'Member and post links disabled. Existing participants can stay or reconnect.',
  unknown: 'Could not confirm link settings. Check again.',
};

function directoryState(data: unknown, id: string) {
  if (!data || typeof data !== 'object' || !('rooms' in data) || !Array.isArray(data.rooms))
    throw Error('Invalid homepage response');
  const row = data.rooms.find(room => room?.roomId === id);
  if (row && (typeof row.title !== 'string' || typeof row.description !== 'string' || typeof row.host !== 'string' ||
    (row.share !== undefined && (typeof row.share !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(row.share))) ||
    (row.availability !== undefined && !directoryAvailabilityLabel(row.availability))))
    throw Error('Invalid room listing');
  return row as (Listing & {roomId: string; share?: string; availability?: DirectoryAvailability}) | undefined;
}

/** The settings show observed homepage availability separately from the host's invitation. */
export function mountHostRoomAccess({document, origin, request, onTitle, closeSharePanels, coverSupported = () => false, onCover = () => {}, ownerProof, hostName, undertakingsSupported = () => false, approvalEntry = () => false, onAccess = () => {}, followQuestion}: {
  /** The sharer's saved question for people asking to follow them (follow-question.ts). */
  followQuestion?: () => string;
  /** The coordinator keeps rooms private until their owner gives the undertakings (ADR-127). */
  undertakingsSupported?: () => boolean;
  approvalEntry?: () => boolean;
  /** The room's level as the coordinator last confirmed it to the owner. */
  onAccess?: (roomId: string, unlocked: boolean) => void;
  /** The owner's person key and their signature naming this room as theirs, published with a listing (ADR-118). */
  ownerProof?: (roomId: string) => Promise<OwnerProof | undefined>;
  /** The owner's nickname, shown as the host of a room listed as it starts. */
  hostName?: () => string;
  document: Document;
  origin: string;
  request: DirectoryRequest;
  onTitle: (title: string) => void;
  closeSharePanels: () => void;
  coverSupported?: () => boolean;
  onCover?: (host?: Host, state?: DirectoryCoverState) => void;
}) {
  const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const form = element<HTMLFormElement>('directory-listing');
  const input = (name: string) => form?.elements?.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
  const cover = input('cover') as HTMLInputElement | null;
  let coverKnown = false;
  const listed = input('listed') as HTMLInputElement | null;
  const openChoice = form?.querySelector?.<HTMLInputElement>('input[name="join"][value="open"]');
  const askChoice = form?.querySelector?.<HTMLInputElement>('input[name="join"][value="ask"]');
  const joinSetting = element('directory-join-setting');
  function showJoinChoice(ask?: boolean) {
    if (openChoice) openChoice.checked = ask === false;
    if (askChoice) askChoice.checked = ask === true;
  }
  const save = element<HTMLButtonElement>('directory-save');
  const hide = element<HTMLButtonElement>('directory-unlist');
  const revoke = element<HTMLButtonElement>('direct-links-revoke');
  const enable = element<HTMLButtonElement>('direct-links-enable');
  const refresh = element<HTMLButtonElement>('room-access-refresh');
  const undertakings = element('room-undertakings');
  const undertaking = element<HTMLInputElement>('room-undertaking');
  const undertake = element<HTMLButtonElement>('room-undertaking-save');
  let connection: Host | undefined;
  // Unknown until the coordinator says. A coordinator from before the undertakings has only unlocked rooms.
  let unlocked: boolean | undefined;
  let undertakingMessage = '';
  let knownPrivateRoom = '', publishedTitle = '';
  let hostInRoom = false, loadingForm = false;
  let visibility: Visibility = 'checking', links: LinkSetting = 'checking';
  let revision = 0, linkEpoch = 0;
  const pending = new Set<string>();
  const mutations = new Map<string, Promise<unknown>>();
  const withdrawing = new Set<string>();
  const linkWrites = new Set<string>();

  function show(id: string, message: string) {
    const label = element(id);
    if (label && label.textContent !== message) label.textContent = message;
  }
  function render(listingMessage?:string, linkMessage = linkLabel[links]) {
    const busy = !!connection && (pending.has(connection.roomId) || withdrawing.has(connection.roomId));
    const label = element('room-visibility');
    if (label) label.hidden = !hostInRoom;
    show('room-visibility', visibilityLabel[visibility]);
    show('directory-host-status', listingMessage ?? (approvalEntry()&&visibility==='host-away'
      ? 'Listed on Home. Accepted followers can enter while someone is keeping the page.'
      : approvalEntry()&&visibility==='waiting-for-share'
        ? 'Listed on Home. People can ask to follow you.'
        : visibilityMessage[visibility]));
    show('direct-links-status', linkMessage);
    for (const action of [save, hide, revoke, enable, refresh, listed, ...listingFields.map(input)]) if (action) action.disabled = !connection || busy || loadingForm;
    const locked = undertakingsSupported() && unlocked === false;
    if (undertakings) undertakings.hidden = !connection || !locked;
    show('room-undertaking-status', undertakingMessage || 'This room is private: four devices, your invitations only, no sharing or downloads outside it, and not on the room list.');
    if (undertake) undertake.disabled = !connection || busy || loadingForm || !undertaking?.checked;
    if (undertaking) undertaking.disabled = !connection || busy || loadingForm;
    if (locked) {
      // A private room cannot be listed or have its links turned on. Hiding a listing still works.
      for (const action of [save, enable, listed]) if (action) action.disabled = true;
      if (listed?.checked) selectListing(false);
      show('direct-links-status', 'Member and post links are off in a private room. Your room invitation still works.');
    }
    for (const choice of [openChoice, askChoice]) if (choice) choice.disabled = !connection || busy || loadingForm || !listed?.checked;
    if (joinSetting) joinSetting.hidden = !listed?.checked;
    if (cover) cover.disabled = !connection || busy || !coverKnown || !listed?.checked || links === 'disabled';
    const coverSetting = element('directory-cover-setting');
    if (coverSetting) coverSetting.hidden = !coverSupported();
    if (revoke && links === 'disabled') revoke.disabled = true;
    if (enable && links === 'enabled') enable.disabled = true;
  }
  function selectListing(selected: boolean) {
    if (listed) listed.checked = selected;
    if (openChoice) openChoice.required = selected;
    for (const name of listingFields) {
      const field = input(name);
      if (field) field.required = selected;
    }
  }
  function setForm(value?: Listing, selected = false) {
    for (const name of listingFields) {
      const field = input(name);
      if (field) field.value = value?.[name] ?? '';
    }
    selectListing(selected);
  }
  function hostRequest(host: Host, body: object) {
    return request({roomId: host.roomId, hostToken: host.hostToken, ...body});
  }
  function setUnlocked(host: Host, value: boolean) {
    if (host !== connection) return;
    unlocked = value;
    if (value) undertakingMessage = '';
    onAccess(host.roomId, value);
  }
  /** Records the owner's undertaking with the coordinator. The room is unlocked only once the coordinator confirms it. */
  async function giveUndertaking(host: Host) {
    const result = await hostRequest(host, {action: 'undertakings', ownContent: true});
    if (!result || typeof result !== 'object' || (result as Record<string, unknown>).saved !== true ||
        (result as Record<string, unknown>).unlocked !== true) throw Error('Undertaking not confirmed');
    setUnlocked(host, true);
  }
  async function readListing(host: Host, version: number, updateForm: boolean, expected?: false | (Listing & {direct: boolean}), allowDirect = true) {
    try {
      const row = directoryState(await request(), host.roomId);
      if (host !== connection || version !== revision) return false;
      const direct = !approvalEntry() && !!row && !!directoryJoinLink(origin, row);
      if ((!allowDirect && direct) || (expected === false && row) ||
          expected && (!row || row.title !== expected.title || row.description !== expected.description ||
            row.host !== expected.host || (!row.availability && direct !== expected.direct)))
        throw Error('Homepage change not confirmed');
      visibility = !row ? 'off-homepage' : row.availability ?? (direct ? 'join' : 'request');
      publishedTitle=row?.title??'';
      if (row) onTitle(row.title);
      if (updateForm && row) setForm(row, true);
      else if (updateForm) selectListing(false);
      return true;
    } catch {
      if (host === connection && version === revision) visibility = 'unknown';
      return false;
    }
  }
  async function readLinks(host: Host, version: number) {
    let setting: LinkSetting = 'unknown';
    let ask: boolean | undefined;
    try {
      const data = await hostRequest(host, {action: 'direct-status'});
      if (data && typeof data === 'object' && 'enabled' in data && typeof data.enabled === 'boolean') {
        const confirmed = 'unlocked' in data && typeof data.unlocked === 'boolean' ? data.unlocked : !undertakingsSupported();
        setting = confirmed && data.enabled ? 'enabled' : 'disabled';
        if (host === connection && revision === version) setUnlocked(host, confirmed);
        if (!approvalEntry() && 'openDirect' in data && typeof data.openDirect === 'boolean') ask = !data.openDirect;
      }
    } catch {}
    if (host === connection && revision === version) links = setting;
    return ask;
  }
  function setCoverState(host: Host, value: unknown, updateForm: boolean) {
    if (!coverSupported()) return;
    const state = directoryCoverState(value);
    coverKnown = !!state;
    if (cover && updateForm) cover.checked = state?.enabled ?? false;
    onCover(host, state);
  }
  async function readCover(host: Host, version: number, updateForm: boolean) {
    if (!coverSupported()) return;
    let value: unknown;
    try { value = await hostRequest(host, {action:'cover-status'}); } catch {}
    if (host === connection && version === revision) setCoverState(host,value,updateForm);
  }
  function applySavedJoinChoice(configuredAsk?: boolean) {
    const verifiedAsk = visibility === 'join' ? false : visibility === 'request' && links === 'enabled' ? true : undefined;
    showJoinChoice(visibility === 'off-homepage' ? false : configuredAsk ?? verifiedAsk);
  }
  async function check(updateForm = false) {
    const host = connection;
    if (!host || pending.has(host.roomId)) return;
    loadingForm = loadingForm || updateForm;
    const load = loadingForm;
    const version = ++revision;
    visibility = links = 'checking';
    render();
    const [, configuredAsk] = await Promise.all([
      readListing(host, version, load), readLinks(host, version), readCover(host, version, load)
    ]);
    if (host !== connection || revision !== version) return;
    if (load || (!openChoice?.checked && !askChoice?.checked)) applySavedJoinChoice(configuredAsk);
    loadingForm = false;
    render();
  }
  async function write(host: Host, body: object & {action: string}, isLinkWrite: boolean, value?: Listing) {
    if (connection !== host || pending.has(host.roomId) || withdrawing.has(host.roomId)) return;
    pending.add(host.roomId);
    onCover();
    const version = ++revision;
    const previousLinks = links;
    visibility = 'checking';
    if (isLinkWrite) {
      linkWrites.add(host.roomId);
      linkEpoch++;
      links = 'checking';
      if (body.action === 'direct-revoke') closeSharePanels();
    }
    render(isLinkWrite ? undefined : 'Saving homepage settings…');
    let listingMessage: string | undefined, linkMessage: string | undefined;
    try {
      const owner = value && ownerProof ? await ownerProof(host.roomId).catch(() => undefined) : undefined;
      if (connection !== host || revision !== version || withdrawing.has(host.roomId)) return;
      if (value && knownPrivateRoom === host.roomId) knownPrivateRoom = '';
      const mutation = hostRequest(host, {...body, ...owner});
      mutations.set(host.roomId, mutation);
      const result = await mutation.finally(() => mutations.delete(host.roomId));
      if (connection !== host || revision !== version) return;
      const key = isLinkWrite ? body.action === 'direct-revoke' ? 'revoked' : 'enabled' : 'saved';
      if (!result || typeof result !== 'object' || (result as Record<string, unknown>)[key] !== true)
        throw Error('Unconfirmed room setting');
      if (isLinkWrite) {
        links = body.action === 'direct-revoke' ? 'disabled' : 'enabled';
        if (links === 'enabled') linkMessage = 'New member and post links enabled. Previously revoked links stay closed to new visitors.';
      } else {
        if (!approvalEntry() && (!('direct' in result) || typeof result.direct !== 'boolean')) throw Error('Unconfirmed listing');
        if (coverSupported()) {
          if ('cover' in result) setCoverState(host, result.cover, true);
          else await readCover(host,version,true);
          if (connection !== host || version !== revision) return;
        }
        publishedTitle=value?.title??'';
        if (value) setForm(value, true);
        else { knownPrivateRoom = host.roomId; selectListing(false); }
        const expected = value ? {...value, direct: !approvalEntry() && 'direct' in result && result.direct===true} : false;
        const [confirmed] = await Promise.all([
          readListing(host, version, false, expected),
          previousLinks === 'checking' ? readLinks(host, version) : undefined,
        ]);
        if (!confirmed) listingMessage = 'Settings saved. Could not confirm homepage visibility. Check again.';
        return;
      }
      await Promise.all([readListing(host, version, false, undefined, body.action !== 'direct-revoke'),readCover(host,version,true)]);
    } catch {
      if (connection !== host || revision !== version) return;
      visibility = 'unknown';
      if (isLinkWrite) {
        links = 'unknown';
        linkMessage = 'Could not confirm the link change. Check again.';
      } else {
        listingMessage = 'Could not confirm the listing change. Check again or save again.';
        if (previousLinks === 'checking') await readLinks(host, version);
      }
    } finally {
      pending.delete(host.roomId);
      linkWrites.delete(host.roomId);
      if (connection === host && revision === version) render(listingMessage, linkMessage);
      else if (connection?.roomId === host.roomId) void check(true);
    }
  }
  /** Only the old coordinator takes an admission setting as part of listing. */
  function saveListing(value?: Listing, coverEnabled = coverKnown && cover ? cover.checked : undefined, ask = askChoice?.checked === true) {
    const host = connection;
    if (!host) return;
    const body = value ? {action: 'listing', listed: true, ...(!approvalEntry()?{openDirect:!ask}:{}), ...value, ...(coverSupported() && coverEnabled !== undefined ? {coverEnabled:links !== 'disabled' && coverEnabled} : {})} : {action: 'listing', listed: false};
    return write(host, body, false, value);
  }

  if (listed) listed.onchange = () => { selectListing(listed.checked); render(); };
  if (form) form.onsubmit = event => {
    event.preventDefault();
    if (!listed?.checked) { void saveListing(); return; }
    const field=input('title');
    const currentTitle=field?.value.trim()??'';
    const checked=currentTitle&&currentTitle===publishedTitle?{name:currentTitle}:checkRoomName(currentTitle);
    if ('problem' in checked) {
      show('directory-host-status',checked.problem);
      field?.focus?.();
      return;
    }
    void saveListing({title: checked.name, description: input('description')?.value.trim() ?? '', host: input('host')?.value.trim() ?? ''});
  };
  if (hide) hide.onclick = () => { void saveListing(); };
  if (revoke) revoke.onclick = () => { if (connection) void write(connection, {action: 'direct-revoke'}, true); };
  if (enable) enable.onclick = () => { if (connection) void write(connection, {action: 'direct-enable'}, true); };
  if (refresh) refresh.onclick = () => { void check(); };
  if (undertaking) undertaking.onchange = () => { render(); };
  if (undertake) undertake.onclick = () => {
    const host = connection;
    if (!host || !undertaking?.checked || pending.has(host.roomId) || withdrawing.has(host.roomId)) return;
    pending.add(host.roomId);
    undertakingMessage = 'Saving…';
    render();
    void giveUndertaking(host).then(() => { undertakingMessage = ''; }, () => {
      undertakingMessage = 'Could not confirm this. The room is still private. Try again.';
    }).finally(() => {
      pending.delete(host.roomId);
      if (connection === host) void check(true);
      else render();
    });
  };

  // Seed before publishing. A second save must not race the earlier network write.
  let questionQueue = Promise.resolve();
  async function writeQuestion(host:Host,question:string) {
    const write = questionQueue.then(async () => {
      if (connection!==host) throw Error('Room changed');
      const result=await hostRequest(host,{action:'follow-question',question}) as {saved?:boolean;question?:string};
      if (connection!==host || result?.saved!==true || result.question!==question) throw Error('Question not confirmed');
    });
    questionQueue=write.catch(()=>{});
    return write;
  }
  function seedTitle(id: string, title: string) {
    if (connection?.roomId!==id || isPlaceholderName(title)) return;
    // A previous coordinator may reject the optional title. The room link still works.
    return hostRequest(connection,{action:'room-title',title,onlyIfMissing:true}).catch(()=>{});
  }

  return {
    async withdrawOnLeave(host: Host, leavingHostId: string) {
      // An unsent listing loses authority now. Only a request already sent needs to settle.
      if (connection?.roomId === host.roomId) revision++;
      if (knownPrivateRoom === host.roomId && !mutations.has(host.roomId)) return;
      onCover();
      withdrawing.add(host.roomId);
      render();
      try {
        await mutations.get(host.roomId)?.catch(() => {});
        const result = await hostRequest(host, {action: 'listing', listed: false, leavingHostId});
        if (!result || typeof result !== 'object' || !('saved' in result) || result.saved !== true)
          throw Error('Could not confirm the room was removed from the homepage.');
      } finally {
        withdrawing.delete(host.roomId);
        render();
      }
    },
    async rename(id: string, title: string) {
      const host=connection;
      if (!host || host.roomId!==id || loadingForm || pending.has(id) || withdrawing.has(id))
        throw Error('Room settings are updating');
      pending.add(id);
      render();
      try {
        const result=await hostRequest(host,{action:'room-title',title}) as {saved?:boolean;title?:string};
        if (host!==connection || result?.saved!==true || result.title!==title) throw Error('Name not confirmed');
        if(publishedTitle)publishedTitle=title;
        const field=input('title');
        if(field)field.value=title;
      } finally {
        pending.delete(id);
        render();
      }
    },
    seedTitle,
    /** Gives the room open now the sharer's question. False when this browser is not hosting a room. */
    async followQuestion(question: string) {
      const host=connection;
      if (!host) return false;
      await writeQuestion(host,question);
      return true;
    },
    refreshAvailability: () => check(),
    async connect(host: Host, listNewRoom?: boolean, pageTitle?:string, askToJoin = false, coverEnabled = false, undertaking = false) {
      revision++;
      unlocked = undefined;
      undertakingMessage = '';
      if (listNewRoom === false) knownPrivateRoom = host.roomId;
      else if (knownPrivateRoom !== host.roomId) knownPrivateRoom = '';
      coverKnown = false;
      loadingForm = false;
      publishedTitle = '';
      onCover();
      connection = host;
      hostInRoom = true;
      if (undertakingsSupported() && listNewRoom !== undefined) {
        // A new room starts private. It is listed only after the coordinator has the owner's undertaking.
        if (undertaking) await giveUndertaking(host).catch(() => { undertakingMessage = 'Could not confirm your undertaking. The room is private. Try again here.'; });
        if (connection !== host) return;
        if (unlocked !== true) { setUnlocked(host, false); listNewRoom = false; knownPrivateRoom = host.roomId; }
      }
      const question = followQuestion?.();
      if (question) {
        try { await writeQuestion(host,question); }
        catch {
          if (connection !== host) return;
          show('follow-question-status','Could not confirm the question. Save it again before sharing the room.');
          if (listNewRoom) listNewRoom = false;
        }
        if (connection !== host) return;
      }
      if (listNewRoom === undefined) {
        if (pending.has(host.roomId)) render();
        await check(true);
      } else if (listNewRoom) {
        links = 'checking';
        showJoinChoice(askToJoin);
        // Every new listed room may show a picture, lasting pages included (ADR-111).
        const named={...defaultListing,host:hostName?.()||defaultListing.host};
        await saveListing(pageTitle?{...named,title:pageTitle}:named,coverEnabled,askToJoin);
      } else {
        const version = ++revision;
        coverKnown = true;
        selectListing(false);
        showJoinChoice(false);
        if (cover) cover.checked = false;
        visibility = 'off-homepage';
        links = 'checking';
        render();
        await Promise.all([readLinks(host, version),pageTitle ? seedTitle(host.roomId,pageTitle) : undefined]);
        if (connection === host && revision === version) render();
      }
    },
    disconnect(reset = false) {
      connection = undefined;
      loadingForm = false;
      coverKnown = false;
      onCover();
      revision++;
      visibility = links = 'unknown';
      unlocked = undefined;
      undertakingMessage = '';
      if (reset) {
        hostInRoom = false;
        setForm();
        show('directory-request-status', '');
        element('directory-requests')?.replaceChildren();
      }
      render();
    },
    linkEpoch: () => linkEpoch,
    listed: (roomId: string) => connection?.roomId === roomId && unlocked === true &&
      (visibility === 'join' || visibility === 'request' || visibility === 'waiting-for-share'),
    linksDisabled: (roomId: string) => connection?.roomId === roomId && links === 'disabled',
    /** True only once the coordinator has confirmed the owner's undertaking for this room. */
    unlocked: (roomId: string) => connection?.roomId === roomId && unlocked === true,
    linkWriting: (roomId: string) => linkWrites.has(roomId),
  };
}
