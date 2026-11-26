# ADR-111 · A room is named when it is made, and shows what it is for

26 November 2026. Owner's report: on Home, rooms had no meaningful names. They were listed by date ("Room · Nov 26, 14:37"). A room should be made with a meaningful title, and should have a representative picture, even if that picture is later updated from the running room.

## Why rooms were dates

- Since lasting pages (ADR-092 onwards), **Start a room** made a lasting page named `'Room · ' + date`, unless the owner had filled **Page name**. That field sat inside the closed "Your lasting pages" panel.
- That name became the Home title.
- The same path also turned the Home picture off. A room with a page title was listed with covers disabled, so lasting-page rooms (now every room) never showed a programme photo, even with "Show a recent feed photo" ticked.

## Decision

- **A name is asked for where a room is started.** **Room name** sits above **Start a room** and **Start with a tab**, with the placeholder "What are you watching? e.g. Spain v England".
  - Starting without a name, or with one of the names Same End used to invent ("Room · …", "My page", "Live room"), stops before anything is created, says why and puts the cursor in the field.
  - "Start with a tab" checks the name before the tab picker opens.
  - The lasting-pages panel's own "Page name" still works.
- The heading, the owner's **Your rooms** list, and the public Home card use the room name. Authenticated invitees receive the name in their existing room connection. Open viewer sessions also refresh it with their membership. The current invitation URL stays valid after renaming.
- Owners of old date-named lasting rooms see **Save name** when opening the room. A name-only change updates the saved title without replacing Home settings, join requests, link credentials or photo consent. A failed save remains available to retry.
- The homepage start buttons and the lasting-page panel each show their own public photo choice when the room is being listed. Starting with a tab uses the choices made before opening the screen picker.
- Home draws an emblem from the name until the host has opted in and successfully posted a programme photo. Photos in the feed travel between peers. The existing bounded public cover uses a reduced copy of a posted programme photo.
- Private titles persist with lasting-page metadata and are sent only through authenticated room messages. Public Home still draws from explicitly listed rooms.

## Verification

- `checks/room-name.test.mjs` covers required names, placeholders, emblems and title message validation.
- `checks/app-welcome-membership.test.mjs` exercises production-mode name validation and authenticated title updates.
- `checks/room-access.test.mjs` covers independent cover choices and a rename retry preserving unsaved listing settings.
- `checks/persistent-page-coordinator.test.mjs` verifies title changes require the owner, title-only saves preserve cover consent, Home entry and pending or approved requests, and private invitations retain the title through epoch renewal.
- `checks/room-name-browser.mjs` exercises the owner’s heading, named Home card, opted-in photo setting and an invited viewer opening the room.

Test fixtures may still use the fallback **Test room** when a name is omitted and the coordinator explicitly enables test mode.

## Rollout

Deploy the coordinator before the frontend so the owner-only title action and membership metadata are available when the interface starts using them. Older frontends can ignore the optional title fields. An updated frontend against an older coordinator can still create and join rooms and show existing directory names. Private title delivery and confirmed title-only renames require the updated coordinator.
