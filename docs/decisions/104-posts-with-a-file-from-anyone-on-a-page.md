# ADR-104 · Posts with a picture, sound or video from anyone on a lasting page

24 November 2026. A lasting page carried files only when they came from a shared tab. The owner and readers could post words but not their own picture, sound or video.

The composer on a lasting page gains one control, **Add picture, sound or video**. Pictures become JPEG no larger than 1600 pixels on a side. MP4 video and M4A sound go as they are, up to the page's existing 32 MB limit for one file. Other file types are refused in plain words.

The owner's file goes straight onto the signed page as a post, and reaches readers peer to peer like every other saved post. Only the owner signs the page, so anyone else's file is an offer: the owner sees who is offering what, with its size and words, and chooses **Add to my page** or **Not this one**. Nothing is transferred before the owner agrees. The owner's device then pulls the file from that person in 256 KB parts, checks the size and that the bytes are the kind they claim, and posts it under the name given. The person offering serves those parts only to peers they offered to and only while the offer stands, whether or not they pass on other people's files. One person may have three offers waiting; an owner holds at most twelve. An offer ends after ten minutes, when either person leaves, or when the owner answers.

A room with no lasting page has no control: files there still come from the shared tab. A reader's file is not kept if the owner is away; the reader is told it was not added. The name on an offered post is the name its sender typed, as with chat.

`checks/page-contribution.test.mjs` covers offer, agreement, refusal, a file that is not what it claims, limits, leaving, and who may fetch a part.
