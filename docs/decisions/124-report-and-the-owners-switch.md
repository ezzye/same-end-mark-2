# ADR-124 · Report, the site owner's switch, About and House rules

28 November 2026. Slice 6 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md). Owner decisions of the same date: reports are kept for 30 days and an email says one is waiting; the site is for adults; the switch is a page on the site opened by a secret key; the pages show Unsigned Media Ltd and a contact address.

## Decision

- **Report** is on every room card on Home, on every post in a room, on each person in the lists under People, and as "Report this room" under People while in a room. It opens one form: a reason from six, and an optional note of up to 300 characters.
- **What a report holds:** the room and its title and owner as the coordinator knows them, the person's key and nickname where one was named, a name for the post made from its kind and time, the reason, the note and the time. It never holds what was shared. It does not say who sent it, and the coordinator records no address with it.
- **Where reports go:** the coordinator keeps up to 100 reports and up to ten for a room. A small index enforces these limits and each report has its own 30-day expiry. The owner page stops showing it at expiry. DynamoDB removes expired rows asynchronously. [DynamoDB time to live](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html) Dismiss deletes a report and its index entry together. When the coordinator has two addresses verified with Amazon SES, it emails the site owner that a report is waiting, with the reason only, at most once in ten minutes. The queue keeps the report if sending email fails.
- **The site owner's switch** is a second small record: rooms held off Home, rooms closed, and person keys refused, at most 200 of each.
  - A room held off Home is left out of the public and follower lists, and the coordinator stops serving its public cover. It carries on for the people in it and keeps its invitations.
  - A closed room also stops taking new requests or resolving direct links. The room owner can still withdraw a listing. The coordinator checks closure when issuing a connection ticket, when it is used and when a new member authenticates. Previously admitted connections continue.
  - A refused key cannot list a room, plan a room or publish a room to followers. Its rooms and plans are left out of Home. The coordinator verifies an owner proof supplied when publishing, and remembers the room's latest verified directory identity if the listing or follower publication is withdrawn.
  - Each can be undone with Allow again.
- **The owner page** is part of the site, reached from About. It asks for the owner's key, keeps it in memory while the owner page is open, and sends it with each request. The coordinator compares a hash of it in constant time. Without `SITE_OWNER_KEY` there is no owner page and the switch cannot be used.
- **About and House rules** are two dialogs in the one document, opened from Home. They load with the page and make no request. About says where things are kept, that the writing uses an outside AI service, that people in a room can see each other's internet address, that gone is not secret, how notifications pass through, what the site owner can and cannot do, and who pays. House rules say the site is for adults of 18 and over, what is not allowed, and how to report and complain. The contact address comes from the coordinator (`SITE_CONTACT`) so that changing it needs no new release. About also shows the company's number, where it is registered and its registered office, which a UK company's website must carry. Each comes from the coordinator (`SITE_COMPANY_NUMBER`, `SITE_COMPANY_PLACE`, `SITE_COMPANY_OFFICE`) and is hidden until it is set.
- The coordinator caches the switch for up to fifteen seconds for public discovery and other directory actions. Socket admission reads the current switch and checks its version in the admission transaction.

## What this does not do

- The site owner cannot see what was shared and cannot delete anything from a person's device. About says so.
- A person whose key is refused can make a new key. The switch slows a person down; it does not identify or bar them.
- Nothing checks age. The House rules state the rule; the children's access assessment says what follows from that.
- Reports are anonymous, so they can be false or repeated. The limits bound the cost, and the site owner judges each one.

## Checked against misuse

- The report form takes no free text other than the note, and the coordinator refuses control characters and anything over the limits. A post's name is restricted to letters, digits and four punctuation marks.
- A report for a room that does not exist is refused, so the record cannot be filled with invented rooms. A person reported from a list names no room, and only twenty such reports are held at once. Ten reports for one room and 100 in all are the ceilings; when full, the form points to the contact address.
- The owner key is never stored by the coordinator in the clear beyond its environment, never logged, and never returned. A wrong key gets the same refusal whatever was asked.
- The email carries no detail, so a mailbox holds nothing about any person.

## Rollout and verification

Deploy the coordinator first. The public list and `/api/config` carry `report: 1` when the coordinator takes reports. The config flag lets private-invite visitors report before visiting Home. `/api/config` carries `ownerPage: 1` and `contact` when those are set. `checks/report.test.mjs` covers the record, the limits, the owner key, the switch, the directory obeying it, the email and the three views. `checks/report-browser.mjs` runs a visitor, a room owner and the site owner through reporting and the switch at phone width.

The local checks exercise AWS adapter ticket issuance, socket connection and membership authentication with in-memory storage, along with report expiry and local restart. Production connection checks and a real email through Amazon SES still need live evidence.

**Adversarial review requested:** `infra/site-safety.mjs` (the owner key check, the limits, the cache), the places `infra/room-directory.mjs` consults the switch, the new line in the socket-ticket path of `infra/aws-control.mjs`, and the wording of About and House rules.
