# ADR-089 · Return to a listed room after closing the browser tab

A host who accidentally closes the Same End tab can return from Home using their existing browser profile and invitation until the original expiry. The browser asks them to select the source tab again.

Home may continue to show the public metadata of a previously listed room while the sharer is away. The directory distinguishes a disconnected host from one who is choosing a tab. Both states show actual occupancy and withhold the join action. Explicit withdrawal removes the listing. Clients that do not request these states continue to receive active rooms only.

Update, 21 November 2026. A returning host makes their listed room joinable as soon as their room connection is ready. Restarting tab capture is optional. While the host is away, Home still shows the existing listing and occupancy without offering entry to new guests.

With temporary copies enabled, the device retains signed standalone photos and their JPEG bytes, transcripts, Editor posts, and match updates alongside the existing saved chats and clips. Restoration checks the room, source, expiry and signed revisions. A recovered transcript is historical and does not commission another Editor post. The feed saves its local order by stable post identity so reopening separate stores does not rearrange the conversation. Copies are bounded by the existing room lifetime and local storage budgets. Data that no device kept cannot be recovered.
