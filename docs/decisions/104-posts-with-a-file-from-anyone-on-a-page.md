# ADR-104 · Posts with a picture, sound or video from anyone on a lasting page

24 November 2026. The composer on a lasting page can attach a picture, MP4 video or M4A sound file. Pictures are decoded and turned into JPEG at up to 1600 pixels on a side. The file limit is 32 MiB. The app checks JPEG structure and dimensions or MP4 container and track type before saving. Actual video and audio decoding depends on the reader’s browser.

The owner's file goes straight into the signed page. A reader's offer, including its caption, size and content digest, goes only to the authenticated host link for the current lasting-page connection. Opening that host connection requires the host credential issued following proof of the page owner's signing key. A keeper acting as a reader uses the viewer role. The owner can accept or decline an offer. Only the authenticated host link can request bytes or answer the offer, and only while that offer is current.

After the owner accepts, their device pulls the attachment directly from the reader in verified 256 KiB objects. The existing WebRTC transport divides each object into smaller wire messages. The reader serves their own offered file even with forwarding turned off. The owner checks the received size, content digest and media type before writing the post. The app reports success after the coordinator confirms the signed page revision containing that post and its attachment.

One reader can have three offers pending. The owner can see twelve pending offers and process one attachment at a time. Offers expire after ten minutes or when either peer disconnects. A pending duplicated offer does not start a second transfer. A confirmed receipt is tied to the same offer and content. The sender sees when a decision could not be confirmed.

Rooms without a lasting page retain their existing composer. The name on an offered post is the name the reader typed, as with chat.

The contribution and page-writer checks cover the owner route, keeper-viewer isolation, release of an offer on disconnect, malformed media, duplicate decisions, a file spanning several peer objects, and positive acknowledgment after the signed page advances.
