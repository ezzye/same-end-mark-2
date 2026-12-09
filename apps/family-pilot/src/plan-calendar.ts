import {sayWhen} from './local-time';
import type {RoomPlan} from './room-plan';

/** A plan has a start and no end. A calendar needs both, so an entry runs for two hours. */
export const EVENT_LENGTH_MS = 2 * 3_600_000;
const SITE = 'Same End';
const stamp = (atMs:number) => new Date(atMs).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escaped = (words:string) => words.replace(/\\/g, '\\\\').replace(/[;,]/g, mark => '\\' + mark).replace(/\r?\n/g, '\\n');
const bytes = (words:string) => new TextEncoder().encode(words).length;

/** A calendar line is at most 75 bytes; a longer one carries on after a line break and a space (RFC 5545). */
function folded(line:string):string {
  const parts:string[] = [];
  let part = '';
  for (const letter of line) {
    if (bytes(part + letter) > (parts.length ? 74 : 75)) { parts.push(part); part = ''; }
    part += letter;
  }
  return [...parts, part].join('\r\n ');
}

const about = (plan:RoomPlan, link:string) => `${plan.host} is opening a room on ${SITE}.\nYour invitation and your way in: ${link}`;

/** A calendar file any calendar can open: the room's title, its time as an instant, and the link that lets its holder in. */
export function calendarFile(plan:RoomPlan, link:string, now = Date.now()):string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Same End//Planned room//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${plan.id}@sameend.com`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(plan.atMs)}`, `DTEND:${stamp(plan.atMs + EVENT_LENGTH_MS)}`,
    `SUMMARY:${escaped(plan.title)}`, `DESCRIPTION:${escaped(about(plan, link))}`, `LOCATION:${escaped(link)}`, `URL:${link}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escaped(plan.title)}`, 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '']
    .map(folded).join('\r\n');
}

/** A name for the file that every desktop and phone accepts. */
export const calendarFileName = (plan:RoomPlan) =>
  `${SITE} ${plan.title.normalize('NFKC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'room'}.ics`;

export const calendarFileFor = (plan:RoomPlan, link:string, now?:number) =>
  new File([calendarFile(plan, link, now)], calendarFileName(plan), {type:'text/calendar'});

/** Opens Google Calendar with the entry filled in. Nothing is saved until the person presses Save there. */
export function googleCalendarLink(plan:RoomPlan, link:string):string {
  const url = new URL('https://calendar.google.com/calendar/render');
  url.search = new URLSearchParams({action:'TEMPLATE', text:plan.title, dates:`${stamp(plan.atMs)}/${stamp(plan.atMs + EVENT_LENGTH_MS)}`,
    details:about(plan, link), location:link}).toString();
  return url.href;
}

/** What the host sends: who, what and when in the host's own time, then the guest's own link. */
export function invitationMessage(plan:RoomPlan, link:string, zone:string, locale?:string) {
  const body = `${plan.host} invites you to “${plan.title}” on ${SITE}, ${sayWhen(plan.atMs, zone, locale)}. This link is yours alone: it has the calendar entry and lets you in.`;
  return {subject:`${plan.title}, ${sayWhen(plan.atMs, zone, locale)}`, body, link, text:`${body}\n${link}`};
}
