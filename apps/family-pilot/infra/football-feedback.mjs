import {createHmac, randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {DAY, cleanText, validDay} from '../football-fixture.mjs';

// A distinct private inbox. No moderation alert, IP address, public listing or AI request contains a tip.
const inbox = 'FOOTBALL-TIPS';
const lifetime = 14 * DAY;
const hour = 3600_000;
const failure = status => ({status, data:{sent:false}});
const sent = () => ({status:202, data:{sent:true}});
function fields(input, now) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'country,date,kind,match,note' ||
      !['missing','channel','details'].includes(input.kind) || !validDay(input.date,now)) return;
  const match = cleanText(input.match, 190), note = cleanText(input.note, 280), country = cleanText(input.country,64);
  if (!match || !note || note.length < 3 || typeof input.country !== 'string' || (input.country && !country) ||
      /@|(?:\+?\d[ \-()]*){9,}/.test([match,note,country].join(' '))) return;
  return {kind:input.kind,date:input.date,match,country,note};
}

export function footballInbox({notes, ownerKey, now = Date.now}) {
  if (typeof ownerKey !== 'string' || !/^[\w-]{43,128}$/.test(ownerKey)) return;
  const live = item => (item?.data?.items ?? []).filter(row => row.at + lifetime > now());
  function put(item, items) {
    return {key:inbox, expected:item?.version, data:{items}, expiresAtMs:now() + lifetime};
  }
  async function submit(input, address) {
    const at = now(), value = fields(input, at);
    if (!value) return failure(400);
    if (!isIP(address || '')) return failure(503);
    const slot = Math.floor(at / hour);
    const name = createHmac('sha256',ownerKey).update('guide-rate/1/' + slot + '/' + address)
      .digest('hex').slice(0,32);
    const key = inbox + '-RATE#' + name;
    for (let retry = 0; retry < 4; retry++) {
      const [counter,item] = await Promise.all([notes.get(key),notes.get(inbox)]);
      const items = live(item), used = counter?.data?.used ?? 0;
      if (used >= 5 || items.length >= 80 || items.filter(row => row.at > at - hour).length >= 20) return failure(429);
      if (items.some(row => Object.entries(value).every(([field,text]) => text === row[field]))) return sent();
      const tip = {id:randomBytes(9).toString('base64url'),at,...value};
      if (await notes.transact([put(item,[tip,...items]),
        {key,expected:counter?.version,data:{used:used+1},expiresAtMs:(slot+1)*hour}])) return sent();
    }
    return failure(503);
  }
  return {
    async receive(body, address, type) {
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type || '')) return failure(415);
      try { return await submit(body,address); } catch { return failure(503); }
    },
    async read() { return live(await notes.get(inbox)); },
    async dismiss(id) {
      if (typeof id !== 'string' || !/^[\w-]{12}$/.test(id)) throw Error('Invalid tip');
      for (let i=0; i<4; i++) {
        const item = await notes.get(inbox);
        const filtered = live(item).filter(row => row.id !== id);
        if (!item || await notes.transact([put(item,filtered)])) return;
      }
      throw Error('Could not dismiss the tip. Try again.');
    },
  };
}
