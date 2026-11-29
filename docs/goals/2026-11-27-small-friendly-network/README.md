# Goal · A small, friendly social network

27 November 2026. Owner decisions. This goal takes precedence over [live rooms](../2026-11-21-live-rooms/README.md) and [a page that stays](../2026-11-22-a-page-that-stays/README.md), and changes them only where stated below. The owner's full plan, with a drawn mock-up of the three screens, is the document "Same End: plan for a small, friendly social network" of the same date.

## The aim

Same End is a small social network where people share what they are watching with people they know, or are getting to know. Everything shared sits on the devices of the people in the room and stays for as long as one of them keeps it. The owner hopes to make new friends with it, not money.

## Six promises

1. **Easy in.** A link, one tap, one nickname. No account, email or password.
2. **Simple.** Three screens: Home, Room, People.
3. **On the edge.** Content lives in the browsers of the people in a room. When they close, it is not available, and the page says so plainly.
4. **The user is not the product.** No adverts, no tracking, no ranking, nothing sold. The site holds as little as it can and says what that is. More like Wikipedia than Facebook.
5. **Small on purpose.** Built for tens of people, with every running cost capped.
6. **Safe to bring family to.** A stranger cannot reach a person, only a room.

## What the owner decided

1. **Followers.** One-way follow, accepted once by the owner, with Follow back offered on accepting. An accepted follower can open every room that owner starts. Follow replaces Request to join. This reverses "profiles, followers" under "Not in this goal" in live rooms.
2. **Nicknames.** People go by a nickname typed once. A real name is never asked for. A key made in the browser keeps a person the same person tomorrow.
3. **No timer.** Content lasts for as long as a device holding it is online: a browser left open, or the keeper app. The owner removes what they do not want. Closing the browser is allowed, and the content is then simply not available. The keeper app is how a room is kept for longer; nobody needs it to take part.
4. **AI writing** is on by default for every room. An owner can switch it off for their room and add their own comments in chat instead.
5. **AI budget.** Spending must average under a set amount per day across each week. The default is £1 a day. When the week's budget is spent, rooms carry on with clips, photos and chat and no written reports.
6. **The code will be public.** The network of people and their relationships matters more than the code. The repository's history must be checked for keys and passwords before it is opened.
7. **Child safety.** The owner wants to keep people who would harm children off the network, and to meet the Online Safety Act. Copyright and the conditions for sharing remain separate questions.

## What follows from these

- **The site holds no map of who follows whom.** A person's lists live in their own browser. A follower's browser asks which of the rooms it follows are open; the owner's browser decides who to let in.
- **Nothing gives a stranger a way to approach a person.** No people search, no suggested people, no private messages. Two people talk only in a room.
- **Pictures need trust.** In a listed room, someone the owner has not accepted can read and type, and cannot post a picture, clip or sound.
- **Left out on purpose:** like counts, follower counts, a ranked feed, streaks, adverts, analytics.
- **Said openly on an About page:** the writing uses an outside AI service; people in a room can see each other's internet address; a room that has gone can still have been screenshotted.

## Slices

Each is releasable on its own and deletes something before it adds.

| | Slice | State |
|---|---|---|
| 1 | The three-screen shell: Home, Room and People as tabs, phone width first, no new behaviour | Released 27 November, [ADR-116](../../decisions/116-three-screens.md) |
| 2 | A person: a key and a nickname per browser, asked for once | Released 27 November, [ADR-117](../../decisions/117-a-person.md). Nobody posts without a nickname |
| 3 | Follow and People. Part one: a request to join becomes a request to follow; Accept, Ignore, Block; a follower goes into later rooms without asking; the three lists under People | Part one patches delivered 28 November, [ADR-118](../../decisions/118-follow.md) and [ADR-119](../../decisions/119-sealed-requests.md): who is asking is sealed to the owner. Still to do: following from inside a room and Follow back; putting someone out on Remove or Block; pictures only from accepted people |
| 4 | Home for you: the people row, rooms from people you follow first, plain card states (Live now, Earlier, Away, Planned), planned rooms shown in the reader's own time zone with Remind me, rooms kept off Home shown to followers by a private code; Home opens for a host in their room | Patches delivered 28 November, [ADR-120](../../decisions/120-home-for-you.md), [ADR-121](../../decisions/121-planned-rooms.md), [ADR-122](../../decisions/122-rooms-for-followers.md) |
| 5 | Tell me: browser notifications when someone you follow starts a room. Addresses are held in owners' browsers and pass through the coordinator unstored. The page becomes installable, which iPhone needs | Patches delivered 28 November, [ADR-123](../../decisions/123-tell-me.md). Needs a signing secret set at deploy and a check on real devices |
| 6 | Report on rooms, posts and people; the site owner's switch (off Home, close, refuse a key) on an owner page; About and House rules, for adults of 18 and over; the written Online Safety Act file | Patches delivered 28 November, [ADR-124](../../decisions/124-report-and-the-owners-switch.md). The Online Safety Act file is a draft for the owner to check and sign. Needs the owner key, contact address and SES addresses set at deploy |
| 7 | Keeping for longer: Remove and Keep as plain buttons on every post, for an owner (the page) and for a reader (their own device); the limit on each device; one page, Keep a room for longer, offering the apps as they are; an Android app that keeps a room with the screen off | Patches delivered 28 November, [ADR-125](../../decisions/125-keeping-for-longer.md). The Android app builds and is unit tested but has not run on a phone; it is published only after that |

Also open: the weekly AI budget and the owner's switch for AI writing (decisions 4 and 5) belong to the gateway and room settings and can ship beside any slice.

## Done means

- A new person on a phone goes from a WhatsApp link to reading in one tap, and to following in two, typing only a nickname.
- A follower is told when a room starts and opens it with no link.
- With the owner's browser closed, the card says Away within a few seconds and never shows an endless spinner.
- A room left open in a browser overnight is still readable the next day.
- A stranger in a listed room cannot post a picture, and a report from that room reaches the site owner.
- A full session's network log shows no advertising or analytics requests and no media sent to the site.
- A month's running cost is known and under the owner's figure.
