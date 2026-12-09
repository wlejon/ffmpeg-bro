[← The manual](../manual/README.md)

# Use cases

Twelve people with twelve ordinary jobs, each one driven end to end by a script
that records what it cost. Not "does the application work" — the suites in
`tests/` already ask that and the answer is yes — but **could somebody have got
there, and what did they have to know first.**

Every one of these runs. Every one asserts the file that came out. The costs
below are measured by the scripts rather than argued for here. The journeys are
not registered with ctest: each needs a process of its own, so they are run by
hand, and the tally is read out of the records they write.

```
./build/Release/ffmpeg-bro-headless ui/ tests/usecases/uc03_lossless_cut.js   # one journey
./build/Release/ffmpeg-bro-headless ui/ tests/usecases/run_all.js             # the tally, after running them
```

Six of the twelve have write-ups here (UC01–UC06). The other six journeys run
and are recorded like the rest; their write-ups are not written yet.

## Who this application is for

The honest answer, and it is the thing the numbers are for.

The navigation is **ffmpeg's architecture**: inputs → streams → a filter graph →
encoders → a muxer → an output, drawn as the six-stage spine (`Capture → Sources → Compose →
Graph → Encode → Write`, with Find opened on `/` over Compose). That is a real and defensible choice — it is why this app can
express stream copy, per-stream mapping, two-pass, bitstream filters and 180+
containers when an NLE-shaped one cannot — and it is stated as a principle in
AGENTS.md: *put new capability where ffmpeg puts it.*

The cost of that choice is measurable, and here it is:

| | |
|---|---|
| Average job | **5.8 steps, 2.2 stages, 1.8 ffmpeg concepts, 0.9 hidden controls** |
| Jobs needing no ffmpeg vocabulary at all | **3 of 12** — trim, join, overlay |
| Most-required concept | **what a muxer is** — 6 of 12 jobs |

So: this is an application for **somebody who already knows ffmpeg's model** and
wants to see what they are doing. For that person it is very good, and several
of the journeys below say so out loud — the muxer picker searching extensions,
the container query narrowing the codec list, versions built by recursing
through the same `buildSpec()`, the three meanings of "subtitle" kept genuinely
apart.

For anybody else, the three jobs that need no ffmpeg vocabulary are the three
the timeline already covers, and every other job requires learning a piece of
ffmpeg before the control in front of you means anything.

**That is not fixed by explaining more.** The Write stage once carried eight
paragraphs against twelve controls and the fix applied to it was to fold them
behind ⓘ, which changed how much text was on screen and changed nothing about
what the person had to know. A concept that must be understood to proceed is a
concept whether it is explained on the page, behind a disclosure, or in the
manual. The work list below is about **removing the requirement**, not about
wording it better.

## What each job costs

| | job | steps | stages | ffmpeg | hidden |
|---|---|---|---|---|---|
| [UC01](uc01-trim-and-post.md) | Trim the dead air off a recording and post it | 5 | 2 | 0 | 0 |
| [UC02](uc02-small-enough-to-send.md) | Make it small enough to send | 6 | 3 | 2 | 0 |
| [UC03](uc03-lossless-cut.md) | Cut an excerpt out without re-encoding it | 7 | 2 | 4 | 2 |
| [UC04](uc04-change-the-container.md) | Change the container without touching the video | 5 | 2 | 2 | 2 |
| [UC05](uc05-one-frame-as-a-png.md) | Get one frame out as a PNG | 8 | 2 | 3 | 3 |
| [UC06](uc06-just-the-audio.md) | Get just the audio out, as an mp3 | 5 | 2 | 2 | 1 |
| UC07 | Join several clips end to end | 4 | 2 | 0 | 0 |
| UC08 | Burn subtitles into the picture | 7 | 4 | 1 | 1 |
| UC09 | A master and a small proxy out of one edit | 5 | 2 | 1 | 1 |
| UC10 | Record the screen to a file | 7 | 2 | 3 | 0 |
| UC11 | Record and stream at the same time | 5 | 1 | 3 | 1 |
| UC12 | Put a logo in the corner | 5 | 2 | 0 | 0 |

## The three that are wrong rather than merely expensive (historical findings)

Most of what follows is a cost. The original audit flagged three findings as
defects — places where the application did something other than what the person
asked and said nothing. `ui/` has since addressed or surfaced each of them:

**A trimmed clip exports with black on the front.** [UC01](uc01-trim-and-post.md).
Plain head-trimming a clip in Select (`V`) still moves its start forward and
leaves a gap at zero (`B` or Alt-drag `rippleTrim`, `Q`, or right-clicking the
gap and choosing *Close this gap* closes it). Write now explicitly warns before
export (`the first X.X s are black — nothing is on the timeline before the first
clip...`), rather than presenting the padded length silently.

**Dropping a subtitle file on the window does nothing at all.**
UC08. Originally this failed silently with no input, clip, or message. Dropping
an `.srt` on the window now keeps the subtitle input, jumps to `Sources` with
its card selected, and flashes instructions for wiring or burning it in.

**Dropping several clips stacks them instead of joining them.**
UC07. Originally three dropped files landed on three tracks at time zero with
the top track hiding the others. `openBatch` now joins 2 dropped files
end-to-end on one track, and opens 3+ files in `Grid` layout (`Opened N clips
as a grid`) so every clip is visible instead of hidden under the top track
(joining 3+ clips sequentially still requires dragging them onto one track).

## The work list

Every shortfall the twelve journeys recorded, grouped by what would fix it.
These are ordered by how many journeys each would help.

### 1. There is no second answer to "where does the file go"

UC10, UC11. Capture
has **Save to** and **Container**; Write has **Write to** and **Format**. Same
questions, different names, different stages, nothing carried between them —
plus Capture's own video codec, audio codec, quality and *Also write*. The one
thing the two stages do share is the tee destination editor, which is the proof
that they are one question.

The spine reads `Capture → Sources → Compose → Graph → Encode → Write`
(six cards, with `Find` opened as an overlay on Compose) with arrows, and a
recording takes none of those arrows: it is written by Capture and then
re-opened at Sources. Capture is a separate recording pipeline drawn ahead of
the six-card spine.

### 2. The app cannot answer the question people actually ask

[UC02](uc02-small-enough-to-send.md). The question is a **size**. Every control
is a quality. There is still no field anywhere that takes target megabytes, and
no pre-preview estimate for a constant-quality (CRF) encode — which is the
default and what every preset sets. Write now prints an estimated size in
Bitrate and Constrained modes and a measured estimate after Preview, which
removes the manual `bitrate × duration ÷ 8` arithmetic there, while leaving
target-MB sizing and pre-preview CRF estimates unanswered.

### 3. The right answer is filed under its mechanism

[UC03](uc03-lossless-cut.md), [UC04](uc04-change-the-container.md),
[UC05](uc05-one-frame-as-a-png.md), [UC06](uc06-just-the-audio.md),
UC09. Every one of these jobs has a correct, fast,
well-built answer in the application, named after the ffmpeg mechanism that
implements it and placed where that mechanism lives:

| the job | where the answer is | what it is called |
|---|---|---|
| cut without re-encoding | Write, below the stream list | *Copy it instead* → *Cut `<file>`* |
| change the container | Write, two unrelated controls | *Rewrap* then *Change* |
| save one frame | Monitor right-click, or Write muxer picker | *Save this frame as a picture…*, or *image2* + *One picture* |
| export the audio | Write, delete a row + pick a muxer | — |
| master and proxy | Write, a `· 0` fold | *Also write* |

UC03 is the sharpest: a stream copy is the right answer to a large share of
everything anybody asks a video tool for, it is instant and lossless, and
nothing on the ordinary path ([UC01](uc01-trim-and-post.md)) mentions that it
exists.

### 4. One intention, several unlinked controls

[UC04](uc04-change-the-container.md), [UC06](uc06-just-the-audio.md),
[UC05](uc05-one-frame-as-a-png.md). "Put this in an mp4" is two presses in two
places in an unstated order, and doing only the first succeeds while producing a
file identical to the input. (*One picture* has since been linked: it now
automatically snaps the range to the playhead frame and strips `%04d`.)

### 5. Two stages do the same job and nothing says which

UC12. A logo can go on Compose (a clip on a track
above, placed by the viewer's own rectangle) or on Graph (an `overlay` node).
Both are correct and they are different renders. The spine puts them side by
side with an arrow, which reads as *and then* rather than *or*.

## What the journeys measure, and what they cannot

Each step records the stage it happened on, any **ffmpeg concept** it cannot be
taken without, and whether the control had to be **uncovered** first — a fold
opened, a picker searched. The concept vocabulary is fixed (`CONCEPTS` in
[tests/usecases/journey.js](../../tests/usecases/journey.js)) so that the tally
across journeys adds up; a concept is on the list when the control cannot be
used correctly without it, not when the application merely says the word.

Two limits, stated because the numbers are otherwise easy to over-read:

- **The step list is the path somebody who already knows the application
  takes.** It is the floor, not the ceiling. Nothing here measures whether the
  path would have been *found*, and the real cost is worse than the recorded one
  everywhere.
- **A gesture that cannot be synthesised is driven through the model**, with a
  note where that happens. A drag on a clip edge is one intention and is
  recorded as one step whether it went through the mouse or through
  `trimClip`.

Each journey ends in `got()` — an assertion on the file that came out, which
fails the build — and any number of `shortfall()`s, which are recorded and
printed and deliberately do not. That split is what lets this suite exist: a
record that failed the build every time it found a design problem would be
deleted in a week, and one that passed while the person got the wrong file would
be worth nothing.
