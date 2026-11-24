# ADR-107 · Fetch kept-page files from several peers

24 November 2026. A kept-page file has a signed, ordered list of content hashes. Previously the reader fetched each part in order, usually from the first peer that advertised the page, even when other readers had copies. An offer describes the current signed page. Holders may have only some of its parts.

Request separate parts on up to four peer links with one active part request per link. A holder that finishes can take the next part. A failed part can move to another holder. An idle holder can take over an overdue part, and the receiver cancels the duplicate once verified bytes arrive. A sole eligible holder retains the existing transport timeout. Each part uses the same wire format and verification as before. The reader still assembles the complete file in signed order before playing it.

Apply the same scheduler to automatic kept-page copies. A viewer's deliberate Play takes priority. The replica bounds foreground file bytes before admitting each part and respects the local storage budget for background copies. The peer engine still authorizes each send against the current page. A reader forwards verified copies by default and can turn forwarding off in their browser. Smaller live-room media and the coordinator keep their existing transfer paths.

Scheduler tests cover departures, stalled parts, late suppliers, cancellation, and complementary partial copies. Browser qualification compares actual cold playback against the exact published revision with the same holders and verifies replica recovery when the original sharer leaves.
