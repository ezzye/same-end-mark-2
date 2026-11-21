# ADR-090 — A programme photo for a listed room

The public directory opens without joining a room. A new listing has a typographic cover and keeps its title, headcount and join or away status as the room develops.

The host can let the latest programme photo become the room cover. The public choice is visible before a new room starts and editable in its homepage listing. Existing rooms start with their previous privacy settings. This path accepts a photo only after the host has published it to the feed. A guest upload, an unsent frame, a caption and chat history are outside its scope.

The host makes a separate JPEG up to 320 × 240 and 32 KiB. One coordinator thumbnail is the owner-approved public exception to peer-only programme media. It remains available while the host is away. The directory sends a revision with the listing and visitors fetch the photo when the card approaches the viewport. The room's full photos, sound and video still travel through peers.

An authenticated write identifies the current consent generation and previous revision. Unlisting, withdrawing consent, disabling shared links or expiry makes the thumbnail unavailable. Replacing it also invalidates its old URL. The image endpoint has a no-store response. A visitor who has already received an image can keep their own copy.
