# Opening a shared reply after its authors have left

The old public frontend (`app-f43905cfb3f9c193.js`) could show a new member a reply without the post it answered. The only connected holder had both signed messages saved. It had reopened its tab after the two authors left, and ten later comments had pushed the conversation out of the most recent eight. The newcomer followed the reply author's shared link. Its reply was selected after 508 ms but remained under replies for unavailable posts throughout a 90-second observation. The holder sent the reply twice and never sent the parent. The browser completed the functional and cleanup checks for this reproduction.

## Receiver and holder behaviour

A willing holder that has both signed text messages now sends the parent immediately before the selected reply. This lets the receiver place the reply under its author’s original post. The holder uses any remaining response slots for recent room messages. It still sends at most nine envelopes per selected request and eight for a request without a selection. Eligibility is checked on each envelope. A participant who declines forwarding can still supply their own reply.

The eight selected pins keep their existing meaning. While a reply is pinned, its immediate text parent gets priority among the other stored records. Memory remains capped at 40 envelopes and IndexedDB at eight selected and 32 others. After admission, restored records still require valid signatures against the room’s current binding snapshot. Missing, expired or deleted parents cannot be reconstructed from a reply. This change concerns sharing messages **inside the admitted room**. The social preview remains under the author’s control.

## Local room and comparison

1. Two different admitted participants wrote a parent post and a reply. A third member received their signed messages, retained both, and kept an unsent draft. The reply author generated the selected-post link using the ordinary Share control.
2. After ten newer posts, both authors left. The holder closed its page, leaving the room empty, then reopened the room in the same storage context. Both signed records were present after reopening.
3. A fourth isolated participant started with an empty feed store. The local test loaded the entry page before following the selected link via hash navigation. The public test navigated to the link in a fresh context. The limit was 90 seconds from connection to the reopened holder.
4. On the local candidate the parent reached the newcomer at 524 ms and the reply at 592 ms. Both were byte-for-byte equal to the originally signed messages. The newcomer saw one parent with the correctly attributed selected reply inline. The holder’s draft survived and joining triggered no playback. Five observed app responses across the four browser contexts all matched the candidate script SHA-256. The resource and cleanup audits passed.

The original local and public runs both stopped during an incomplete paired process sample. Their incomplete delivery observations are retained separately. Another local trial hashed the candidate working directory but imported the baseline server. Its failure cannot be attributed to the candidate. A later run inspected the actual app responses and verified the parent and reply, but incorrectly expected an extra script fetch on a same-document hash navigation. The final local run checked all five response bodies against the candidate bytes.

The independent critic reproduced the old omission and eviction. Focused checks on the repair covered opt-out, same-ID records from different authors, pinned parents under churn and IndexedDB reopening with eight distinct pinned reply-parent pairs inside the 40-record ceiling. This qualifies part of SF-03, SF-06 and SF-07 in one room. Physical networks, full-session retention and all-holder loss remain separate gates.
