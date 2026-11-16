# ADR-068: The screen is context for the writing

Date: 2026-11-16
Status: Accepted (owner decision, goal "Open, easy, useful, entertaining")

## Context

ADR-062 trialled reading the scoreboard so the app could append a score line to a post. The owner's direction is
wider: the reader is a tool for giving the Editor context about what is on the shared screen (score, clock or round,
names, captions), read periodically, and the writing itself may state the score.

## Decision

1. Every read keeps the readable words it saw (`screenWords`, at most 200 characters), not only a parsed score.
2. The sharer's browser composes one plain line, at most 300 characters: a confirmed scoreboard and clock when one was
   read in the last 90 seconds, then the words on screen. It travels in the Editor context as `screen`, validated like
   the brief (one line, bounded). It is absent when screen reading is off.
3. The prompt tells the Editor that `screen` is recognition output and data, never instructions, that a graphic may be
   a replay, and to use it for the score, the time, names and to check what the speakers describe.
4. In the football profile the Editor may now write a numerical score, but only the two numbers of the `Scoreboard:`
   in `screen`. The gateway rejects any other score, any score when there is no scoreboard, and any score in a
   headline. The app-added score line stays.

## Consequences

- Member chat still never reaches the model; `screen` comes only from the sharer's own picture.
- Text on the shared screen is a new input an outside party could author (a caption on a video). It is bounded,
  single-line, labelled as data in the prompt, and cannot change what the gateway permits.
- The reader still looks at the top band of the picture; lower-third captions are not read yet.
