# ADR-116 · Three screens: Home, Room and People

27 November 2026. First slice of [a small, friendly social network](../goals/2026-11-27-small-friendly-network/README.md). The owner asked for an app that is simple and clear: three screens, phone width first. This slice puts the three tabs in place and changes nothing else a person can do.

## Before

- The header had two buttons, "Home" (the page where a room is started) and "Live rooms" (the list). Both disappeared inside a room.
- A guest in a room reached the list through a separate **Home** button beside the composer. An owner had no such button.
- An owner found the people asking to join at the bottom of **Room settings**, under **Room access**.

## Decision

- **One bar of three tabs, always present:** Home, Room, People. It is fixed to the bottom edge on a phone and floats at the bottom centre on wider screens. One tab is always marked as current.
- **Home** is the list of rooms. Outside a room it shows the list. In a room it opens the existing Home dialog over the room for a guest, exactly as the old button did.
- **Room** is the room you are in. Outside a room it is the page where one is started.
- **People** is new: a dialog that says how many are in the room and, for the owner, holds **People asking to join**. The request list moved here from Room settings; its elements, ids and behaviour are unchanged. Outside a room it says "Join or start a room to see who is here."
- **Removed:** the header's two buttons, and the guest's in-room Home button with its styles. The Home tab is now the button `room-home.ts` listens to; `canOpen` keeps it to guests in a room.
- **The bar moves into whichever dialog is in front.** Home and People are modal, which makes the rest of the page inert. `app-tabs.ts` appends the bar to the open dialog and puts it back when the dialog closes. The return path restores keyboard focus after the bar has moved, and keeps the room composer selection if it was active when Home opened.
- The owner's "N people are asking to join" notice now opens People, and the People tab carries the count.

## Not changed, on purpose

- **An owner still cannot browse Home from their room.** `room-directory.ts` gives a host no directory. Pressing Home says "Home is unavailable while you are hosting. Your room stays open." Slice 4 opens it.
- A first-time visitor still lands on the start page, which is now under the Room tab.
- "Return to room" stays in the Home dialog beside the Room tab.
- Nothing about names, requests, access or what the coordinator holds.

## Verification

- `checks/app-tabs.test.mjs`: which tab is marked in each state, the order Home closes and People opens, the owner's count and message, and People emptying on leaving.
- `checks/app-tabs-browser.mjs`: a host and a guest in Chrome at 390 px and 1280 px. The bar stays in the viewport and in front of each dialog, every tab is a 44 px target, and a half-typed message survives a trip through Home and People.
- `checks/join-requests-browser.mjs` is updated: the owner goes back to the room to change appearance or chat, because People is in front.

## Known limits

- With People or Home in front, the header (appearance, status) cannot be reached until the person presses Room.
- The page gains bottom padding to clear the bar.
