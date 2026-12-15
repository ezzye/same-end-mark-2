# ADR-138: A host invites people to a planned room: a calendar entry, a link of their own, a reply, and the way in

8 December 2026 decision, integrated for release review on 9 December. The original patch was tested in Chrome with a phone-sized viewport. Calendar files from the integrated build also passed the native macOS iCalendar parser across both UK clock changes. A successful deployment and device acceptance are recorded separately.

**15 December update.** [ADR-142](142-personal-invitations.md) uses the planner’s local guest label to record the follower after admission. An RSVP alone never grants a follow.

## The decision, in the owner's words

"Host need to make/send calendar invites to friends and families for a room and event starting at a specified time and date. I suppose similar functionality to Eventbrite."

Asked how, the owner chose:

1. **Sending** is from the host's own apps. Same End makes the message and the calendar entry; the host sends it by WhatsApp, Messages, email or the device's share sheet. The site sends no email and is given no addresses.
2. **Entry**: each guest gets a link of their own that lets them straight in, once, as entry rule (1) of [ADR-128](128-entry-by-approval.md) allows. The invitation is the approval.
3. **Replies**: a guest answers Going or Can't make it, and only the host sees the list.
4. **Visibility**: the host chooses, when planning, whether the room is shown on Home or kept to the people invited.

## Why

A planned room ([ADR-121](121-planned-rooms.md)) was a public card and a reminder kept in a browser. It gave a host nothing to send, a guest nothing to put in a calendar, and at the time itself a guest still had to be on Home, ask to follow and wait. A family event needs the opposite order: the people are chosen first.

## Decision

**A ticket per guest.** The host adds a guest by a name of the host's choosing ("Mum"). The host's browser makes a 32-byte ticket and keeps the name and the ticket; the coordinator is given only the ticket's SHA-256. The guest's link is `/#invite=<plan>.<ticket>`, in the fragment, which browsers do not send to the site.

**What the link opens.** The guest's browser shows the ticket to the coordinator and is given the plan, which it checks was signed by the planner. The page shows the title, the host and the time in the guest's own time zone; Add to calendar (an `.ics` file) and Google Calendar; and Going / Can't make it with a name. While the invitation is visible it checks every twenty seconds and on reconnection. Come in appears when the host opens the room.

**The calendar entry** is a standard iCalendar file: the instant in UTC, two hours long because a plan has no end, an alert fifteen minutes before, and the guest's own link as its URL and location. It is made in the browser. **Share…** opens the device’s share sheet with the invitation message and the guest’s link. **Calendar file** downloads the same guest’s event for attaching to a message or email.

**The reply** is sealed in the guest's browser to the planner's sealing key (ECDH P-256, HKDF, AES-GCM, padded to one length) and kept by the coordinator against the ticket's hash. The planner signs the sealing key for the plan, so a guest never seals to a key the planner did not name. Only the planner's browser opens replies. The coordinator holds no guest's name, in either direction.

**The way in.** When the host is in a room, their browser tells the coordinator that the plan's guests come into it: signed by the planner, with the room's host token. The coordinator adds the ticket hashes to that room's one-use invitations ([ADR-128](128-entry-by-approval.md)), and from then a guest's ticket is an ordinary invitation: `/#go=<room>.<ticket>`. One browser gets in and can come back; another browser with the same link is told it has been used. The host’s browser links an unassigned plan automatically from half an hour before its start until a day afterwards when exactly one eligible plan matches the room title. Overlapping matches, different titles and moving an existing plan require the host to choose **Let guests into this room**. A guest added while the room is open can come in as soon as their invitation is registered. Final admission checks the current grant and claims the guest’s browser along with membership. Withdrawal or taking down the plan closes unused links, including a room door already visible in another tab.

**A plan for invited people only** carries `invited: true` and is signed with different words (`same-end-plan-v2`), so nobody can move a plan onto Home or off it. The coordinator keeps it with the others, counts it towards the planner's three, and leaves it out of the list it gives Home. The planner sees it from their own browser's record; a guest sees it by their ticket.

**Order and size.** One guest is added or withdrawn per request, each signed with a count that only goes up, so a request stays under the coordinator's 2,048 bytes and an old one cannot be sent again. A plan can have 24 invitations.

## Coordinator changes

New actions on `/api/directory`, none needing a room: `guest`, `guest-replies`, `plan-room`, `invitation`, `invitation-reply`. The coordinator binds guest tickets to a room after checking the planner signature and the host capability. `GET` adds `guests: 1`. The guest list shares the existing withdrawal record for each plan, `NOTE#PLAN-WITHDRAWN#…`, expiring with the plan. Taking a plan down atomically replaces that list with its withdrawal marker. No new table or permission. The coordinator deploys first: an older page ignores what it does not know, and a newer page hides invitations until the coordinator says `guests: 1`.

## What the coordinator can and cannot see

It sees how many people a plan invited, which tickets have replied and when, which room the guests were sent to, and a guest's ticket once that guest opens their link. It cannot see the host's names for guests, the names guests reply with, or whether a reply is yes or no.

## Limits, said plainly

- The names and links live in the browser that planned the room. Clearing its data, or using another browser, loses the guest list; the invitations already sent still work.
- A room holds four devices with the host's, or eight after the undertaking ([ADR-127](127-private-by-default.md)). A plan can have 24 guests. When the live room reaches its device limit, the next guest sees that the room is full.
- A link passed on before its guest uses it lets the other person in instead. That is the nature of a one-use link.
- The downloaded calendar file requests a 15-minute alert. Google Calendar’s web form uses the guest’s calendar settings. Same End sends no reminders.
- Moving a plan's time is not built: take it down and plan again, which needs new invitations.
