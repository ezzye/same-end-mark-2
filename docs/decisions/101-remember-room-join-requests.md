# ADR-101 · Remember join requests in the requester’s browser

Home shows **Your join requests** above the room list. After closing or refreshing the tab, the same browser checks the coordinator for the requester's current status. An approval offers **Join room**. A decline remains visible until dismissed or until the coordinator no longer holds the request.

The browser keeps one receipt per room in origin-scoped storage. It contains the room ID and title, request ID, and requester credential. Display names, notes and approval details stay outside that store. Browsers that block storage can still request access and get a notice to keep the tab open.

Fetching a status or attempting entry preserves the receipt through temporary failures. A successful join, dismissal, or confirmed invalid request removes the matching receipt. Stored receipts expire after two days, which covers a day waiting for an away host and a day in a live room. The coordinator still decides how long each request or approval is valid.

The browser and coordinator request formats remain compatible. The browser check exercises refreshing as a requester, closing before owner approval or decline, revisiting Home, and deliberately joining after approval.
