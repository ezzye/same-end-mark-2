# ADR-117 · A person: one nickname and one key per browser

27 November 2026. Second slice of [a small, friendly social network](../goals/2026-11-27-small-friendly-network/README.md). The owner decided people go by a nickname typed once, never a real name, with a key made in the browser so a person is the same person tomorrow.

## Before

- The composer carried a "Display name (optional)" field. It was empty on every visit and cleared on leaving a room, so a name was typed again in each room.
- The form for asking to join a room asked for "Your name" each time.
- Nothing in the browser said who a visitor was from one visit to the next. A peer's id lasts for one connection.
- A room showed how many people were in it, and no names.

## Decision

- **One person per browser profile.** `person-store.ts` keeps a record in IndexedDB (`same-end-person`): a nickname, an Ed25519 public key, and its private key held as a non-exportable `CryptoKey`, the way `owner-room-store.ts` holds a room's key. The key is made silently on the first visit. Two tabs opened together agree on one key because the read and the write share a transaction.
- **The nickname is asked once, where it is first needed.** The composer's field is now "Nickname". The first post that goes out with something in it saves it. From then on the field is hidden in every room and every visit, and posts go out under the saved nickname.
- **A nickname is still optional in chat.** A person can post without one and is shown as "Participant", as before. The question stays in the composer until it is answered. Requiring it would have changed what a guest can do and broken every check that posts without a name; a follow request (slice 3) is where a nickname becomes necessary.
- **People shows who you are** ("You are Kit9." with Change, or "You have not picked a nickname." with Pick a nickname) and lets the nickname be changed or cleared.
- **People shows who is here.** "Here now" lists each connected person by the name they last posted under and marks the room owner. People who have not posted are counted: "2 people have not said anything yet." This uses the chat the page already has. No message is added to the wire.
- **The request form starts with the nickname**, is labelled "Your nickname", and a first request saves the name used.
- **Removed:** the per-room display name and its reset on leaving a room.
- A nickname is one line of at most forty characters. Control and invisible characters are trimmed away, not refused.

## What the key is for

Nothing leaves the browser yet: the key is not sent, shown or signed with in this slice. It exists now so that the person who follows someone in slice 3 is the same person who picked the nickname today. `ownsKey` proves the pair matches and is covered by tests.

## Not changed, on purpose

- Names are whatever people type. Two people can use the same nickname, and "Here now" will list both.
- The host's display name on a listed room is still set in Room settings and still defaults to "Host".
- Nothing about the coordinator, the gateway or any signed format.

## Verification

- `checks/person.test.mjs`: cleaning a nickname; the same key and nickname on the next visit; two tabs agreeing; clearing; a damaged record; no storage; the composer asking once; changing under People; who is here.
- `checks/person-browser.mjs`: an owner and a guest in Chrome at 390 px. The key is made unasked and cannot be exported; the nickname is saved with the first post and not asked again; People names who is here; a changed nickname is carried by the next post; the same key and nickname are there on the next visit.
- `checks/app-tabs.test.mjs` gains the "Here now" list.

## Known limits

- Clearing the browser's data, or a second device, makes a new person. Linking devices is a later slice.
- Private browsing keeps the person only for that window.
- A person who never posts is never named in "Here now".
