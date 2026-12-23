# Fortis house style (measured from the samples)

Measured frame by frame from `public/brand/` on 2026-11-24. The samples win over any other
guideline. Coordinates are output pixels, origin top-left. Reference frames: `docs/reference/`.
Items marked **OPEN** need a decision or a missing file before the renderer can match them.

| Sample | Size | fps | Length | Hospital |
|---|---|---|---|---|
| `shorts_sample1.mp4` | 1080×1920 | 25 | 51.36 s | Fortis Hospital, Mulund |
| `shorts_sample2.mp4` | 1080×1920 | 25 | 63.18 s | Fortis Hospital, Kalyan |
| `long_sample1.mp4` | 1920×1080 | 29.97 | 136.86 s | S.L. Raheja Hospital – A Fortis Associate |

Encoding of all samples: H.264 yuv420p, AAC 44.1 kHz stereo 128 kb/s, ~1.2–1.45 Mb/s video.

## Hospitals (one brand, four hospitals)

The hospital decides the corner logo, the end screen and the organisation line.

| Hospital | Corner logo asset | Short end screen | Long end screen |
|---|---|---|---|
| Fortis Hospital, Kalyan | `Logos/FORTIS LOGO MULUND KALYAN.png` (Fortis \| IHH) | `Short End Screen/Kalyan.mp4` | `Long End Screen/Fortis Hospital, Kalyan.mp4` |
| Fortis Hospital, Mulund | `Logos/FORTIS LOGO MULUND KALYAN.png` | `Short End Screen/Mulund 1.mp4` | `Long End Screen/Fortis Hospital, Mulund.mp4` |
| Hiranandani Hospital, Vashi – A Fortis Network | `Hiranandani final logo.jpeg` | `Hiranandani End Screen final for shorts.mov` (alpha) or `Short End Screen/Hiranandani, Vashi.mp4` | `Long End Screen/Fortis Hiranandani Hospital, Vashi_.mp4` |
| S.L. Raheja Hospital – A Fortis Associate | `Logos/sl raheja logo.png` | `Short End Screen/Raheja.mp4` | `Long End Screen/S. L. Raheja Hospital- A Fortis Associate (2).mp4` |

Paths are under `fortis_assests/drive-download-20261012T070657Z-1-001/` unless at the folder root.
End screens: short 1080×1920 25 fps 5.08 s, no audio; long 1920×1080 25 fps 6.51 s, near-silent audio (−55 dB).

**End screen logo (Shorts):** for Kalyan and Mulund the corner logo (Fortis | A member of IHH Healthcare) stays on
over the end screen, in the same place and size as during the film; their end-screen files do not include it.
Switched per hospital with `logoOnEndScreen` in `src/lib/brand/hospitals.ts`.

## Shorts (1080×1920)

### Corner logo
- White box flush with the top-right corner: **x 630–1080, y 0–122** (450×122), the same for every type of Short (the
  user's rule, 2026-12-17): Short, Myth vs Fact, BG cut and both short testimonials, "Stay tuned" card included.
- Inside it, the logo artwork at **scale 0.296** of the 1414×463 asset. The Fortis mark starts at x 636,
  y ≈ 40; IHH ends at x 1033.
- Shown on the speaker shots for the whole film. **Hidden while b-roll is full screen** and on the end screen.

### Bottom gradient
- Black gradient over the picture (speaker and b-roll alike, not the end screen): opacity 0 at
  **y ≈ 1110**, rising linearly to **≈ 0.9 at y 1920**. Measured on a white wall: 253 → 183 (y 1380)
  → 109 (y 1620) → 59 (y 1800).

### On-screen text (OST)
- Two lines, centred on **x ≈ 547** (not 540). Line 1 white, line 2 yellow **#FBDD03**, always (the editors' rule,
  confirmed 2026-12-08). A third line (text too long for two) is white; the last line is the yellow one. Text on one
  line: the planning document's bold words yellow, the rest white. No box, no outline.
- Line 1 glyph box y **1339–1392**; line 2 y **1400–1457** (top of line 2 is always at 1398–1406).
  Cap height ≈ 40 px, so about **56 px** bold font; line pitch ≈ 62 px.
- Widest line seen: 601 px (x 250–851). Lines are split by the editor: line 1 is roughly the first half
  of the phrase, line 2 the rest ("Medical And Surgical / Checks Ensure Safety").
- Font: **Paralucent Bold** (brand rule for Shorts, given 2026-11-24), sized so the lines fill the
  measured boxes above. Until the font file is supplied, Poppins ExtraBold **54 px** stands in: the median of
  every line measured in both Shorts (49–62 px in the stand-in font; the spread is font difference, the
  editors use one size). Montserrat ExtraBold was 4–14 % too wide. Line split: larger half of the words first;
  a `;` near the middle is a break, a `:` is not ("Blood Pressure / Reading: 220/120").
- Line 2 top sits at y ≈ 1400 (both samples at the start; Shorts 2 later moves it to ≈ 1474 by hand).
- **Timing from the transcript** (2026-12-11/14, the user's rule: the text comes as the doctor says it, and goes when
  it has been said). All headings are matched together, in order (`alignHeadings`): each looks from 8 s before its
  planned time to 8 s after for its words (a word most headings share counts little), said within about a second a
  word of each other (nearer ones count more), at least 30 % of its words, and including one of its distinctive words
  (else it counts half; one long distinctive word, like "surgery", can be enough). It starts on the first of them,
  stepping back within the sentence to an earlier match ("mood, … memory": from "mood") and over the short words
  leading in ("it can be treated", "do you think something…"). It **leaves when its point has been said**: the end of
  the sentence its last word is in, plus 0.5 s, shown at least 1.5 s; not when the next heading comes. A heading not
  heard (a paraphrase, or a talk in Hindi transcribed in English) moves by the drift of the matched headings around it
  and stays until the next (`headingTimes`).
- **Readable, and b-roll with its text** (2026-12-14): a heading is on screen at least its reading time (1.2 s and
  0.3 s a word, at least 2 s: six words, 3 s), unless the next comes first; one whose words were not heard stays at
  most 8 s. A slide with no times of its own plays while its line's point is said, the same moment as its text, for
  at least that reading time (`brollSlots`); a slide with its own label ("Slide 4 (glucose meter)") still comes when
  the label is said. Eagle syndrome Short: each slide within a second of its text (slide 4 had come 3 s early,
  slide 5 ended before "surgery" was said; "Surgery Can Shorten…" was up 1.5 s). The name plate takes the earliest
  pause it fits, playing faster, rather than the longest.
- **Transcripts with no skipped stretch** (2026-12-14): whisper can skip a whole 30 s window after a short first
  sentence ("Start." then nothing until 0:31 on the Eagle syndrome recording). Every stretch of 5 s or more with no
  words and sound in it is transcribed again on its own, with whisper's plain settings (the usual ones heard nothing
  there), and its words put in place; notes like "(speaking in foreign language)" are dropped. Transcripts stored
  before are mended once, before the next render (by the recording's pauses: only stretches with speech).
- **Measured:** Eagle syndrome Short, every heading within about a second of its point, leaving after it (e.g.
  "Feeling Something Stuck…" off at 10.8 s, not 15.4 s); epilepsy Short, within 0.2 s before its words; jaundice
  Short (Hindi), about 1.4 s off on average (was 3.3 s); Shorts 2 sample, 1.11 s from that editor's placement.
- **The name plate** does not go into the last 40 % of a Short while an earlier pause can take it (playing faster).
- **Name plate and a heading in a short doctor stretch** (between b-roll): the heading shows while it is said (at
  least 1.5 s), then the plate takes the rest of the stretch, playing faster if it must; text already up 1.5 s when
  the plate opens is cut short, text that would start under it waits. Before, the plate took the whole stretch and
  the heading waited for it.
- Animation (re-measured frame by frame 2026-12-10, both Shorts): both lines come in **together from just off the
  right edge**, moving left at a **steady ≈ 82 px a frame at 25 fps (≈ 2,050 px/s)**, and **stop dead** in place: no
  easing, no fade, no motion blur. So the entry lasts 0.3–0.45 s depending on the text's width (Shorts 2 at 0.08 s:
  x 986 → 247 in 9 frames; Shorts 1 at 20.8 s: 1024 → 202 in 10 frames). Our films run at 30 fps, so ≈ 68 px a
  frame (same speed). Then it holds. Exit is a cut with the shot change (over a b-roll cut the text rides the
  transition's slide). Code: `shortTextSlideX` in `src/lib/render/layouts.ts`.
- Shown over the speaker **and over b-roll** (same place).

### Name plate
- The hexagon lower-third from `lower third new/Lower thrid 1.mov` (1920×1080, alpha), scaled down.
- Shorts 2: on screen **8.44–13.04 s (4.6 s)**. Hexagon pops in at centre (x ≈ 588, y ≈ 1405) 8.4–9.6 s,
  plate opens to the left 9.7–10.4 s, name types on letter by letter, holds until 12.2 s, closes 12.2–13.0 s.
  Shorts 1: 32–36 s. Not at the start of the film.
- Final layout (Shorts 2): white plate x ≈ 148–935, y ≈ 1328–1482; hexagon x 216–447, y 1303–1507;
  green name bar x ≈ 445–835, y 1287–1355; green underline y ≈ 1472.
- Name: **Bebas Neue**, upper case, white on green ("DR VIVEK …"). Details (designation, Reg. No.,
  hospital): green **#1BA34A**-ish, 3 lines, ≈ 25 px ink height, line pitch 24 px, first line ink x 474–887.
  The samples' details look like Proxima Nova; we use the format's brand font instead (Shorts: Paralucent,
  long: Poppins Regular), sized to the same box.
- **Rebuilt in code** (decided 2026-11-24), because the .mov has a sample name baked in. Shapes and timing
  copy `Lower thrid 1.mov`; the hand mark comes from `Open file/…zip → Fortis Hand.psd`.
- **Placement (Shorts):** always in the samples' place, never moved. The plate covers the text band, and
  the samples never show both at once, so text that would sit under it **waits until the plate closes**
  (at least 1.2 s on screen); if that leaves too little time, the plate plays faster (still ≥ 2 s complete).
  No "dr intro" row: the plate follows the first text panel. Checked on the Shorts 2 render: same position
  as the sample, frame for frame.
- **Shorts text position:** yellow line baseline 1441 px, cap height 41–43 px in our render; Shorts 1 and
  the first part of Shorts 2: 1439–1445 px, 41–45 px. From 13.5 s Shorts 2 drops its text ≈ 72 px (baseline
  ≈ 1515) for no visible reason; Shorts 1 never does, so we keep the standard place.

- **Long details** (2026-12-11): the plate never goes past the frame (24 px clear of its right edge). A line too long
  for that is split in two at the most even word break ("Director- Multi-organ Transplant / & Hepato-biliary
  Surgery"); four lines sit closer (baselines from 506, 30 px apart) between the name bar and the underline, five or
  more also smaller; a line still too wide is made smaller. Up to three short lines are drawn as measured. Code:
  `plateLayout` in `src/lib/render/plate.ts`.

#### Name-plate animation (measured from `Lower thrid 1.mov`, 1920×1080 space, 30 fps)

| Time | Part | Bounds / motion |
|---|---|---|
| 0.07–1.00 s | hexagon (white fill, green border, hand mark, red dot) | grows from a point at (960, 540) to 345×303 px (x 787–1132, y 388–691) |
| 1.00–1.40 s | hexagon | settles to 299×263 px (x 810–1109, y 408–671): ≈ 15 % overshoot |
| 1.43–2.40 s | white plate (pointed ends) | opens symmetrically from the hexagon to **x 405–1514, y 424–655**, ease-out |
| 1.87–2.70 s | hexagon | slides left, centre x 960 → **637** (red dot x 629–646, y 471–489) |
| 2.40–3.00 s | green name bar, underline | bar rises out of the plate, top 411 → **390**; bar + underline right end x **1321** |
| ≈ 2.0–3.5 s | name text | types on letter by letter |
| 3.00–5.00 s | everything | **hold** (stretched or shortened to fit) |
| 5.00–5.40 s | name bar | sinks back into the plate |
| 5.40–5.90 s | plate, hexagon | plate closes onto the hexagon while it returns to centre x 960 |
| 5.90–6.43 s | hexagon | shrinks to nothing |

**As rebuilt (src/lib/render/plate.ts), checked frame by frame against Shorts 2:** placement Shorts scale 0.79,
offset (−171, 976); long scale 1.0, offset (−294, 298). The white plate's right point is at x 1385 (.mov units)
in both samples, or 55 px past the longest details line.

Motion re-measured 2026-12-04 at 30 fps (Shorts 2 from 8.38 s, long from 0.70 s) and checked side by side, frame
for frame, in and out. Real seconds, Shorts / long:
- **Pop-in:** the hexagon grows to 119 % in 0–0.64 / 0–0.88 s while its **frame turns half a turn clockwise**
  (the hand mark inside stays upright), then settles to full size by 1.1 / 1.4 s.
- **Plate** opens around the centred hexagon 1.03–1.38 / 1.28–1.9 s.
- **Details** appear (not before) as the hexagon slides left 1.41–1.82 / 1.86–2.45 s; the **underline draws
  from its right end to the left** 1.39–1.97 / 1.85–2.47 s; the **name bar grows out of its own centre**
  1.55–1.94 / 2.07–2.8 s; the name types 1.89–2.67 / 2.45–3.52 s, each new letter fading in.
- **Out** (last 0.9 / 1.22 s): the bar pales, then shrinks into its centre; the underline pulls back to the
  left; the details fade while the hexagon glides back to the centre; the plate closes onto it; the hexagon
  shrinks quickly to a small dot that lingers a moment. No turn on the way out.
Name: Bebas Neue 40 px (.mov units), centred in the bar. Details 27 px, first baseline 527, 30 px apart, from x 816.

The editors' Shorts placement was first estimated as: Shorts ≈ 0.71× (hexagon centre ends at x ≈ 332,
y ≈ 1405); long ≈ 1.0× shifted left (hexagon x 196–480, centre y ≈ 828). Exact placement comes from the
"Final layout" boxes above and in the long section. Speed differs by sample: Shorts 2 plays the in and out
motions ≈ 1.4× faster than the .mov (pop-in 1.16 s, open 0.7 s, close 0.84 s; total 4.6 s with a 1.8 s
hold); the long sample plays them at about .mov speed (total 5.9 s). The renderer takes a speed per format
and stretches only the hold.

### B-roll
- Full frame (cover crop), replaces the speaker; audio continues underneath.
- Comes in with the samples' blur slide (≈ 0.2 s, see Transitions). OST slides in on top.
- Lasted 2–4 s in the samples.

### Transitions (as the samples, since 2026-11-25; summary under Sound)
- **Speaker ↔ b-roll, b-roll → b-roll** (both formats): blur slide with mirrored edges, plus the whoosh.
  Long films use a gentler version, read from the long sample at 28.9 s: the outgoing shot smears for one frame,
  the incoming one starts ≈ 14 % of the width off and settles over ≈ 0.26 s (Shorts 2's 35 % slide looked jumpy
  in long films and doubled the corner logo at the mirrored edge; 2026-12-04).
- **Speaker jump cuts:** a plain straight cut, no effect or transition, in Shorts and long videos (decided 2026-12-03; the light-leak flash below is no longer used).
- **Cut to the end screen:** straight cut. Every join keeps the 12 ms audio fade.
- No light-leak clip is supplied; the flash is generated in FFmpeg to match Shorts 2 at 16.60–17.84 s
  (25 fps, frames in `docs/reference/short-transitions.png`, row 2):

| Frames (at 25 fps) | Outgoing / incoming picture |
|---|---|
| cut −6 … −1 (0.24 s) | outgoing shot: magenta tint over the frame, then an orange glow (≈ #F7AB84) rising from the bottom-left with pink (≈ #EDB1AA) above it; picture washes towards white. The top third barely changes. |
| cut 0 (1 frame) | pure white #FEFEFE |
| cut +1 | incoming shot ≈ 50 % white |
| cut +2 … +8 (0.28 s) | incoming shot clean at first, then an orange glow at the bottom-right (≈ #925C3B over dark areas) peaking at +3/+4 and fading out by +8 |

  Total ≈ 0.6 s around the join. The audio is not touched by the flash (only the 12 ms fade at the join).
  Light leaks add light (screen blend), so dark areas pick up the most colour.

### Opening and ending (decided 2026-11-24)
- **No opening logo card and no disclaimer** (none in any sample). The film opens straight on the speaker.
- Shorts 2 ends with the hospital short end screen (5.1 s from 58.0 s). Shorts 1 has no end screen; every
  film we make ends with the hospital's end screen (straight cut).

## Long video (1920×1080)

### Corner logo
- Hospital logo in a white box flush top-right: **x 1472–1920, y 0–140** (448×140), the same for every type of long
  video and every hospital (the user's rule, 2026-12-17), as on the channel's Kalyan/Mulund films (≈ 400–455 × 125–140).
  S.L. Raheja had its sample's 512×178 before. Kalyan and Mulund keep it on the end screen too.
- Hidden during full-screen b-roll and the title card.

### Name plate
- Same hexagon lower-third, at the **very start**: **0.7–6.6 s**. Hexagon pops at (x ≈ 663, y ≈ 840),
  plate opens 2.8–3.6 s, holds, closes ≈ 5.6–6.6 s.
- Final layout: plate x ≈ 108–1100, y ≈ 690–965; hexagon x 196–480; name bar x ≈ 480–975, y 690–778.
- Name in Bebas Neue (white on green, ≈ 40 px caps). Details green, 2 lines, ≈ 30 px. In this sample the
  details render in a serif (After Effects font fallback); the Shorts use a rounded sans.

### Title card ("Center OST")
- Uses `Title screen - fortis long video.mov` (1920×1080, 10 s, alpha): mint-green animated background,
  rounded image box on the right (about x 960–1720, y 145–1000).
- Left: headline in **Poppins Bold 109**, written as in the document (not capitals), left-aligned at x 85 on lines
  110 apart, centred on y 528, black with the title's **bold words red** (#FF0000): "Is **Robotic / Cancer Surgery**
  just hype?" (the editors' reference, 2026-12-14; it replaced the earlier Bebas Neue capitals). Without bold words:
  the words after a colon are red, else the last line. Image box: the slide image.
- In the planning document: "Centre OST:" (or "Center OST") with the title after it on the same line or on the lines
  below; the label itself is never shown. The slide of that row is the picture.
- **The picture is optional** (2026-12-14): without a slide for the card, the mint background alone (no frame, with
  the template's grain) and the title centred across the frame.
- **Where the picture is added** (2026-12-14: title card pictures are not b-roll): New edit, its own section "Title
  card pictures" (before "B-roll clips"); in an edit, the On-screen text tab, card "Title card pictures" (Add picture,
  Replace, Remove). Its slide is the row's own, else a fixed one from 1001 up (plan/centre.ts `withTitles`, worked out
  the same way each time, nothing saved); title card slides are never listed or placed as b-roll. From a b-roll folder
  it takes only a file named or linked for its slide.
- Shown ≈ 7.5–13.5 s, hard cut in and out (with a blur at the exit).
- The headline text differed from the document ("PMOS or PCOS" in the document).

### Subtitles
- Full spoken text from the document, as 1–2 line captions, **left-aligned** in a box.
  Each line on its own box starting at x 148 (text from ≈ 162).
- **A sentence is never broken across pages** (Fortis, 2026-12-04: "a sentence should be seen completely on the
  screen"). Whole sentences share a page while they fit in two lines. **Never more than two lines** (the editors,
  2026-12-14, replacing the earlier three-line page): a sentence too long for two is split at its commas or
  semicolons, and a clause still too long two lines at a time.
- Box: black at **≈ 60 % opacity**, **x 148–1775, y 901–1034** (fixed width; text wraps inside).
- Text: white, **Poppins Regular 45 px** (brand rule for long videos, given 2026-11-24; 45 px fills the
  same line width as the sample), line pitch ≈ 60 px, glyphs from x 161. Note: `long_sample1` itself was
  made with Tahoma 50 px (two-storey "a", narrow "O"), so its letter shapes will not match ours.
- **Keywords** (bold in the document) in green **#2A9962**, same weight.
- Shown over speaker and b-roll from 13.5 s to the end screen.

### B-roll
- Full frame, logo hidden, subtitles stay. Scene changes at 29.0, 35.4, 40.6, 43.6, 50.8, 52.4, 53.7,
- A graphic (plain background all round, at least 60 % of the picture) with its own text where the subtitles
  sit is shown whole above them, on its background colour, unless the editor has framed it by hand (2026-12-04).
  55.9, 57.8, 79.4, 101.8, 104.1, 120.7, 123.3 s.
- "Pop-up sticker" slides (document slides 11/12) were also shown full screen.

### Order and ending
- Sections play in **recording-time order**, not the document's order (the document lists 2:49 before
  1:00; the film puts the 2:49 section at the end).
- Hard cut to the hospital long end screen at **130.33 s** (6.5 s).

## Sound
| | Shorts 1 | Shorts 2 | Long |
|---|---|---|---|
| Integrated loudness | −14.8 LUFS | −11.3 LUFS | −17.5 LUFS |
| Loudness range | 1.0 LU | 5.0 LU | 6.3 LU |
| Quietest 0.25 s | −34.5 dB | −33.1 dB | −40.7 dB |

- **Voice cleaning:** background noise is taken out by DeepFilterNet (tools/deepfilter, made once per recording,
  in step with the picture), lowered 24 dB rather than all the way so the voice stays natural. Real recording: room
  noise −49 → −64 dB, voice −1.4 dB. FFmpeg's afftdn made voices sound robotic; it is only the fallback when
  DeepFilterNet is not installed.
- **Voice level is automatic:** the kept speech is brought to −14 LUFS (Shorts) / −16 LUFS (long), raised when
  low and lowered when loud, but only so far that the limiter takes at most 3 dB off the loudest peaks. The old
  fixed +5 dB drove an already loud recording (−13 LUFS) about 6 dB into the limiter, which broke it up. No
  compressor: on real speech it made the peaks stand further out (crest 14.5 → 15–17 dB).
- **Editor's voice controls (Sound tab), all off by default:** Enhance (−3 dB at 250 Hz, +3.5 dB at 3.2 kHz,
  +2 dB air at 10 kHz, de-esser), Softness (brighter ↔ softer: high shelf at 4.5 kHz, a little warmth at 220 Hz)
  and Pitch (±3 semitones, Rubber Band with formants kept; length unchanged, in step with the lips within 10 ms).
  The automatic level is measured after them. "Listen" plays the first 15 s of the film's voice with the
  unsaved settings, so they can be heard without rendering.
- No gap ever falls below −45 dB: there is **background music under the speech**.
- **Music bed.** Shorts 2 has almost no silent gaps, so the bed shows only in its quietest 1–2 % of
  moments: there it sits ≈ 14 dB under the median speech (ours at a −12 dB bed: ≈ 20 dB). We set the bed
  **9 dB under the speech loudness** (Shorts 2 render: quietest 1 % ≈ 18 dB under). Long: pauses −38 to −41 dB.
- **Shorts:** the music **swells on the end screen** within ≈ 0.3 s of the cut, to −6.0 LUFS on Shorts 2.
  We aim 6 dB over the speech, at most −6 LUFS, measured on the part of the track that plays there (the
  whole-track average was ≈ 4 dB off); the −1 dB limiter leaves it ≈ −8 LUFS.
- **Transitions** (read frame by frame from Shorts 2 at 25 fps, and the long sample):
  - **Into or out of b-roll, and b-roll → b-roll** (both formats): a fast horizontal slide with mirrored edges and
    motion blur over the whole frame in the sample; in ours over the picture only since 2026-12-17 (logo, text, subtitles and name plate stay still). The outgoing shot smears for 2 frames, the
    incoming one arrives offset to the right and settles over ≈ 0.2 s (Shorts 2: 5.72, 7.96, 31.18, 33.0,
    42.44, 44.4 s; long: 52.2 s). With it, a whoosh centred on the cut: a full-band noise burst ≈ 0.2 s long,
    a bright hiss: over the sound around it, ≈ +7 dB at 2.8–5.6 kHz, ≈ +20 dB at 5.6–11 kHz, ≈ +13 dB above 11 kHz,
    nothing below 2 kHz. We play `Fortis Background Music/Transition Complex 14.wav` (loudest at 0.24 s, placed on
    the cut), shaped to that: high-pass 4 kHz, +14 dB treble at 9 kHz, 5 dB over the voice's loudness. Shorts 2
    render: +18.6 / +12.8 dB in the top two bands against the sample's +20.3 / +13.2.
    **Shorts since 2026-12-17** (the jump and its mirrored faces were seen as a glitch): the outgoing shot eases 7 % to the left
    over 4 frames, melts into the incoming one over 0.2 s, which glides in from 10 % right over 0.4 s, under a light blur.
    Timed in whole frames at any frame rate; a b-roll's last frame is held to its cut, so the doctor never flashes up
    between two b-rolls. **Normal Shorts** (the user, 2026-12-18): a text belongs to one shot, doctor
    or b-roll (`textInOneShot`), and moves out with it in the transition; never on both. **Other types** keep a text up over a cut, still. A cut just after a text comes in is moved to it.
  - **Doctor → doctor where speech was cut out (jump cut):** straight cut, no effect, no sound (2026-12-03)
    (Shorts 2: 1.2, 17.3, 28.4, 35.1, 40.2, 46.1, 54.7 s; Shorts 1: 12.3, 17.9, 24.8, 30.6, 44.0 s).
    The long sample keeps its jump cuts straight.
  - Supersedes the 2026-11-24 decision (flash at b-roll cuts, straight cuts elsewhere), changed on request to
    match the samples (2026-11-25). The transition sound can be switched off per edit in the Sound tab.
- **Long:** the music carries on at bed level through the end screen (≈ −24 dB), no swell.
- Tracks: `fortis_assests/Fortis Background Music/` (22 tracks, 12 s – 3:08; several come in Short /
  Medium / Main lengths). Which tracks the samples used could not be identified: a fingerprint match failed
  even on a test mix, so that result proves nothing either way. The editor picks the track per film.

## Long video: the doctor's introduction (2026-12-14)

- A time row holding only the doctor's name and details ("0:01 / Dr Tejas Vispute / Consultant- Surgical Oncology /
  Fortis Hospital, Kalyan") is the introduction: it stays in the film, running to the next row. Before, it was dropped
  as "Time with nothing after it", and a long video keeps only the time its rows cover, so the doctor's introduction
  was cut. Plans read before the fix get the row back from that note when the film is made.
- The name plate goes over the introduction, before the title card, as in the editors' reference. When the
  introduction is shorter than the whole plate (7.7 s), the plate opens and closes faster (down to 65 %), the complete
  plate still up 2 s, rather than moving onto the subtitles: long videos show no subtitles under the plate, so it used
  to push two of them off the screen.
- A subtitle is never moved before the end of the line planned before it, even when its first words are heard there
  (the document rewords what is said: "These risk factors include …" was matched 2 s early in "… certain risk
  factors …", leaving the line before it under a second).

## Start and end (2026-12-10)

Every type can be given where the video starts and ends in the recording, all optional: on New edit (below the
recording) and in the Film tab ("Start and end"). The planning document's start and end markers apply when it has
them; a time typed in replaces them, "Clear" goes back to automatic (from the first word to the last) and "Back to
the planning document" undoes a change. Kept as `settings.range` ({ start, end }: a number replaces the document's,
null clears it, left out keeps it). Nothing before the start or after the end is in the film, whatever the type, the
document (a long-video script too) or cuts made by hand.

## Planning documents (actual format)
- **Shorts:** a table. Columns: time range | on-screen text | b-roll slide(s). Rows "Cut This part" mark cuts.
  The on-screen text column may be headed "Pointers" (or "Points", "Key points"); b-roll may be written "B-roll 1"
  instead of "Slide 1", in its own column or at the end of the text ("Affects Mood, Memory & Behaviour B-roll 1"):
  read as slide 1, not as text (2026-12-11).
- **The doctor's details** may follow the table (name, designation, hospital, "Registration No."). "Dr Frame",
  "Dr shot", "Doctor on screen", "Dr talking" are directions to show the doctor, never the name; a "Dr …" line with
  no details after it gives way to a later one that has them (2026-12-11: "Dr Frame" had become the doctor and the
  real details were added to the last row's text). A space before a comma is taken out ("Fortis Hospital , Mulund").
- **The raw recording's link, whatever it is called** (2026-12-11): a link labelled raw, b-roll or with a slide keeps
  that meaning. Without one labelled raw, of the Drive links left a single file is the raw recording (b-roll is a
  folder), else the first in the document; the other unlabelled Drive link is then the b-roll. Google Docs and other
  links are never taken for a recording. New edit offers the raw link above "1. Raw recording" (Import).
- **A line with a problem** (2026-12-11: "0:29–0:29 Bone Graft Is Placed Underneath", or an end before its start):
  kept, not thrown away, and listed under "Check these lines" as "End time is not after start time". (A line with
  only a start keeps its own rule; giving those the next line's time joined a long script's parts across a cut.) Every type: its start and end are when
  its words start and finish being said, from the transcript (render/align.ts alignSpan: its first words near its
  time, its last words within the time it takes to say). Not found, or no transcript: it runs to the next line's time
  (the last line to the document's end, else the end of the recording).
- **Google Sheets links and Excel files** (2026-12-15; `src/lib/plan/read-xlsx.ts`): a sheet is read like a planning
  table: the tab the link points to (else the first visible one), a row a line, bold words and links kept, the time in
  any column, row numbers left out. The sheet must be shared as "Anyone with the link can view".
- **Lines with only a start time** (2026-12-14, the Eagle syndrome sheet: "00:05" in its own cell, the text in the
  next; headings "OST in English", "Suggested B-roll"): each heading stays up until the next line's time. When the
  last line has only its start ("00:40"), the video does not end there: it runs while the doctor keeps talking about
  the subject (`talkEnd`: each following sentence that uses a word of the document's lines, or follows straight on
  from one that did), and stops at a pause of over 2.5 s before other talk, at a second take (the first line said
  again), or at "Thank you"; without a transcript, at the end of the speech. "Associate Consultant" is a designation,
  not a hospital line.
- **Without Start and End lines** (2026-12-11): a Short runs from the first line's time to the last line's end
  ("0:00–0:03 … 0:51–0:58": 0:00 to 0:58, even if the doctor talks on); BG cut and long videos from the first word
  said to the last (transcript). Snapped into the pause around it like the document's own markers, and only where it
  trims more than 1.5 s (else the speech's own start or end: cutting continuous speech for less could clip a word).
  Start and end set on New edit or in the Film tab still win.
  "Start - 0:04 (What)" / "1:03 - End (Pressure)" mark the first and last words. Speaker block at the
  bottom: name, designation, optional "Reg. No. - …", hospital. Header links: "Raw File(s)", "B-roll(s)".
  A slide can carry its own time: "Slide 2(0:36 - 0:37)".
- **Long:** time range lines ("0:22-0:29 Slide 1", "0:34-0:42 Slide 2 (acne) Slide 3 (facial hair)"),
  each followed by the spoken paragraph with **bold keywords**. "0:01-0:07 (Intro)" then the speaker block.
  "Center OST: …" marks the title card. Sections are not in time order. "1:29 Thank you." ends it.
- The editor sometimes rewrote OST text (Shorts 2 "Rest for 10 minutes before measuring blood pressure."
  for the document's "10 Minutes Rest, 1 Minute Apart").

## Fonts

| Use | Font | Where it comes from |
|---|---|---|
| Shorts OST, Shorts plate details | **Paralucent Bold** (brand rule) | **file not supplied yet**; Poppins ExtraBold stands in |
| Long subtitles, long plate details | **Poppins Regular** (brand rule) | `public/brand/fonts/` (free, OFL) |
| Name on plate (long title card: Poppins Bold since 2026-12-14) | Bebas Neue | `public/brand/fonts/` (free, OFL) |

Font names found in the brand files: AE report for the end screens: Montserrat ExtraBold; AE report for
the lower third: Bebas Neue; PSDs: Poppins (Bold, Medium, Regular), Proxima Nova (Bold, Semibold),
Frutiger LT Pro, Myriad Pro. The zipped AE project (`Open file/…zip`) holds logos, PSDs, the .aep and a
mouse-click sound only: no fonts, music or light-leak clips.

## Cut points (checked against the real raw recordings)
- Shorts 2: the editor's film starts at raw 4.10 s and ends at ≈ 63.1 s; ours 3.72 s / 63.01 s. They also
  shortened three long pauses (≈ 1 s in all); we do not (only the document's cuts are made).
- Long: the editor kept raw 0.66–88.2, 113.96–≈141 and 168.1–183.4 s, i.e. the listed ranges in time order.
  They dropped the document's "1:29 Thank you." line; we keep what the document lists.
- A range ends in the first pause of ≥ 0.6 s (a sentence end) within 2.5 s of the planned second. If the
  speaker is still mid-sentence (only breaths < 0.45 s), the search runs on up to 5 s: the long document said
  2:59 but the speaker finished at 183.4 s (3:03), where the editor cut too.

## Name plate and b-roll rules (both formats)

- **The doctor is on screen while the name plate shows.** B-roll never covers it: b-roll that overlaps the plate
  keeps its longer part outside it (at least 1 s), else it is left out, with a warning. This holds for hand-set
  times too; the plate matters more than the b-roll.
- **No text with the name plate, in every type of video** (the editors, 2026-12-15). While the plate is on screen no
  subtitle, caption, text panel or title card (Centre OST) shows, also when the plate's time is set by hand. Captions
  made from the transcript (long "doctor tells" testimonial, BG cut) show only their part outside the plate.
  Planned text: no text panel shows. Text under it first waits
  until the plate closes; if there is no room for that, it keeps only the part outside the plate (at least 0.3 s),
  else it is left out and the edit shows a warning.
- **No flash of the doctor between b-rolls.** If the doctor would be on screen for less than 1.5 s between two
  b-rolls, the two b-rolls meet in the middle of that gap and the film goes straight from one to the next.
- **No b-roll is repeated.** Each slide's clip shows once, at the slide's first mention; a clip is never looped
  (the b-roll ends when its clip does and the doctor comes back); the same file chosen for two slides is used once.
- **Fetching b-roll from the planning document:** a Drive link labelled with its slide ("Slide 2", or a linked
  "Slide 2" cell) is that slide's clip; the b-roll folder fills the other slides by file name, looking inside
  subfolders ("Slide 2 / clip.mp4") and skipping documents. A subfolder's slide wins over a number in the clip's own
  name ("Slide 1 / 2.mp4" is slide 1's). Clips named by topic go to the slide shown at that topic ("Diabetes.mp4" →
  the slide its row lists at "Diabetes", or labelled "diabetes"), never by Drive's alphabetical order. Folder order is
  used only when nothing matched, no file name has a number and there are exactly as many clips as slides. Each clip
  goes to one slide.
- **B-roll keeps the planning document's order:** a slide timed to speech never plays before the slide planned ahead
  of it (times set by hand in the B-roll tab are kept as set).
- **B-roll with no times in the planning document plays when the doctor says it** (from the transcript): a slide
  with a label ("Slide 4 (glucose meter)") appears when the label is said; slides sharing a row whose text lists as
  many things ("Slide 1,2,3" with "Obesity, Diabetes, and Heart Disorders") appear as each thing is said; others share
  the time the row is spoken. Each appears 0.15 s before its word and stays at least 1.5 s (a later one waits if two
  words come too close). Times written in the planning document or set by hand are kept as they are; without a
  transcript the row's planned time is used.
- **B-roll times set by hand** (B-roll tab → "Set times", raw-recording seconds) are kept exactly; a planned
  b-roll that would overlap waits for it, and the 1.5 s rule leaves gaps next to hand-set b-roll alone.

## Recording parts (2026-12-10)

A recording made of several files keeps them (`storage/recording-parts`, listed on the recording as `parts`). The
Film tab's Recording card lists them; "Change parts" removes one, adds one (upload or Drive link) or puts them in
another order, and "Apply" joins them again in the background and prepares the edit again (transcript, framing,
timeline). Cuts, the name plate's times, Myth answer times and corrected captions set by hand are cleared (they were
in the old recording's seconds); b-roll times are kept, to be checked. Recordings joined before parts were kept
can be split back into their files ("Split into its n files", the names from the recording's name): the joins are
where the picture jumps most (FFmpeg scene score, at least 1 s apart and from the ends; on the C7696–C7698 recording
they fell at 62.88 s and 84.0 s, both real camera-file changes), each stretch saved as a part; the recording itself
is unchanged, so nothing in the edit moves. The old recording's files are deleted once no edit
uses it, except parts the new one is made of.

## Doctors and titles (2026-12-09)

- **Doctors list** (Brand page, "Doctors"; stored as `storage/brand/doctors.json`): name, designation and hospital,
  first filled from `fortis_assests/Fortis Doctors.pdf` (82 doctors; its pages are Mulund, Vashi, Kalyan and Raheja, as
  the editors confirmed; a hospital line written beside a doctor, such as "Fortis Hospitals, Mumbai", is kept). Doctors
  can be added, changed or taken out there; "Add from Fortis Doctors.pdf" adds the ones not yet in the list.
- **Name on New edit and in the name plate**: typed or pasted as before, with the list offered as it is typed;
  choosing a doctor fills their designation and hospital (logo and end screen) too. Not for the patient-speaks
  testimonial, whose name is the patient's.
- **Hospital**: chosen from a list when no planning document gives it.
- **Title: optional** for every type. Without one, the edit is named after its type and the doctor ("Short · Dr
  Vivek Mahajan"), else the recording's file name; never the patient's name.

## Google Drive links (2026-12-09)

- The raw recording can come from **several Drive links** (its parts shared one by one), for every type: "Add another
  link"; their files are downloaded and joined in the order of the links (a folder link gives its files in order).
- Links are **checked by themselves** a moment after they are typed or pasted (no "Check link" button), for the
  recording and for b-roll; leaving a box checks what is in it, to say why a link cannot be used.

## Tidying the speech (from the transcript)

- **"Can I start?" is cut** (2026-12-10, every type): a question to the crew in the first 20 s of the kept speech
  ("can/shall/should/may I/we start/begin", "are we rolling/recording", "is it recording", "am I audible", "ready to
  start"), to the end of its sentence, and a short answer after it ("Yes.", "Okay, go ahead."), is cut: the video
  starts with the next words. Cuts made by hand are left as they are.
- **"Thank you" ends the video** (2026-12-10, every type): when the speaker's last "Thank you" / "Thanks" comes in the
  last third of the kept speech, the video ends there (its sentence kept whole: "Thank you so much", "Thank you,
  Fortis Hospital", up to four more words), with 0.35 s of breath; what is said after (talk to the crew) is cut. A
  thank-you earlier in the talk does not end it. Cuts made by hand in the Cuts tab are left as they are.

On by default; switched off in the Cuts tab ("Tidy the speech"). Works on the parts the planning document keeps.

**Cutting pauses** (2026-12-14): "Cut every pause" (Cuts tab, off by default) cuts every pause of 0.3 s or more down to
a breath (0.08 s after the words, 0.07 s before the next); off, only pauses over 0.7 s are shortened, to about 0.35 s.
In the transcript each pause of 0.3 s or more shows as "⏸ 0.8s" between the words: a click cuts it to a breath, a
second click puts it back (`togglePause` in `src/lib/render/cuts.ts`).

**Cutting and keeping words by clicking them** (Cuts tab transcript, 2026-12-14): a word in the film is cut with a
click; a crossed-out word (cut by tidying, by the planning document or by hand) is put back with a click. Shift+click
does the same to every word from the one last clicked. Each reaches half way into the pause either side (at most
0.4 s), so cuts and joins land in silence (`toggleWords` in `src/lib/render/cuts.ts`). Saved 0.8 s after the last
click; "Back to the planning document" undoes them all. Typed times ("Add a cut") still work.

- **Long pauses:** a silence over 0.7 s is shortened to 0.35 s (0.2 s after the last word, 0.15 s before the next),
  the gap the Fortis editor leaves between sentences. A pause in which whisper heard a word is left alone.
- **Fillers (always):** um, uh, uhm, umm, er, erm, ah, hmm are cut with the silence around them, but only with a small
  gap (30 ms) on at least one side: one fused to both neighbours stays, as its cut would take part of them. "Mm hmm"
  (agreement) stays.
- **Fillers (when asked: "Also cut like, so, you know" in the Cuts tab):** "like", "so", "basically", "actually"
  only next to a comma ("So, the patient…"); "you know" and "kind of" always. Off by default: they carry meaning often
  enough that cutting them changes sentences.
- **Fillers missing from the transcript:** whisper leaves out most "um"s unless prompted, so it is prompted with
  them; a sound still missing is found in the audio: between two words, a short sound (0.12–1 s) with silence on both
  sides of it, cut from the middle of the silence before to the middle of the silence after.
- **Stutters (the last take kept):** the same word twice in a row with under 0.25 s between and no comma ("we we
  built"), or the same words twice ("it's the it's the"). Words repeated on purpose are never touched: very, really,
  that, had, is, no, yeah, so, bye, well.
- **Numbers are never cut**, except the exact same number said twice by mistake ("about 20 20 percent": one 20
  goes). A number inside a run of numbers (a phone number, "two two zero") is never a stutter; a restart or retake
  whose number differs from the next sentence's ("It takes 5… It takes 10 days") is kept for the editor to decide.
- **Retake cues:** "let me say that again", "let me start over", "let me try that again", "scratch that", "take
  two": the cue goes; the sentence before it goes too only when the next sentence repeats at least half its words.
- **Restarts:** an unfinished fragment (no full stop, 8 words or fewer, from the start of a sentence) followed, after
  a hesitation of at least 0.15 s, by a sentence that opens with the same words goes. A broken-off word ("hyper-
  hypertension") goes.
- **Possible retakes:** two finished sentences that open the same way ("It was great. It was fun.") are never cut
  automatically; they are listed in the edit's warnings with their times, for the editor to listen to and decide.
- Tidy cuts, like every cut in the doctor's speech, are plain straight cuts: no flash, zoom or other effect.
- Every cut can be switched off in the Cuts tab, labelled Long pause, Filler, Repeated or False start.

## Decided
- Light-leak flash only between speaker and b-roll; straight cuts everywhere else (2026-11-24).
- No opening logo card and no disclaimer (2026-11-24).
- Name plate rebuilt in code, copying the .mov's shapes and timing (2026-11-24).
- Fonts: Shorts use Paralucent Bold, long videos use Poppins Regular (2026-11-24).
- Background music from `Fortis Background Music/`, bed 9 dB under speech; Shorts swell on the end screen.

## Still open
1. The Paralucent Bold font file (.otf/.ttf).

## Colour of overlays (2026-12-04)
- The film is BT.709. Every still (PNG overlay, photo b-roll, logo, name plate) is converted to YUV with the BT.709
  matrix; FFmpeg's default BT.601 had made them darker and duller (subtitle green #2A9962 came out #1F885F).
- Enhance never darkens a shot: a bright white wall (Kalyan, 247) went grey at −0.1 stop.
- Tidy never cuts a word that ends one sentence and starts the next ("…causes diabetes. Diabetes and…").

## Render speed (2026-12-04)
- On a machine with Intel graphics (Quick Sync) the doctor's 4K recording is decoded, cropped and scaled on the
  graphics chip, read once from the start with the kept parts cut out by timestamp (seeking a Quick Sync input lands
  up to ~0.9 s off and would break lip sync). Encode of the 140 s validation film: 63–74 s → 40–48 s. The picture
  matches the processor path (35–42 dB) and stays in step within one frame. Falls back to the processor when the
  chip is missing or fails; STUDIO_HWACCEL=off forces the processor. Crops start on even pixels in both paths.
- Voice cleaning (DeepFilterNet, ~1/6 of the recording) starts as soon as the recording arrives, so the first
  render no longer waits for it. RENDER_PROFILE=<file> writes each render stage's time to that file.

## Rendering in pieces (2026-12-11)

A render after a change makes again only what the change touches. Code: `src/lib/render/pieces.ts` (planning) and
`renderFilm` in `src/lib/render/film.ts`.

- **Frame grid.** Each kept part of the recording (and each card) gets its own whole number of frames, its length
  rounded; everything laid over the film (text, b-roll, subtitles, BG cut captions, the name plate, light flashes) is
  placed on that grid at the same distance from its part's start. So a part's frames depend on nothing before it.
  (Before, parts were rounded against the whole film, so a cut early on could shift every later part by a frame.)
- **Picture chunks.** The picture is cut into chunks of 5 s or more, only at frames where nothing laid over the film is
  half way through (a text panel, a b-roll with its slide transitions, a subtitle, a caption run, the name plate, a
  flash). Each chunk, and the end screen, is encoded on its own (libx264 veryfast, CRF 19, same settings for all) and
  kept under a fingerprint of everything in it: its graph, every input file (path, size, time changed) and the drawn
  stills by their content. Unchanged chunks are used as they are; the rest are made 3 at a time (2 and 4 were slower).
  The chunks are joined without encoding again (FFmpeg concat), then the sound is added.
- **Files drawn for the render** (in its work folder: the name plate's frames, BG cut caption frames) are
  fingerprinted by their **contents**, every frame of a numbered series included. Fixed 2026-12-11: they were
  fingerprinted by name only, so a re-render after the plate's layout changed reused the chunk with the old plate.
  Chunks saved before the fix (PIECES_VERSION 1) are all made again once.
- **Sound** is made in one pass for the whole film (voice on the same frame grid, music, question voice, whooshes,
  limiter) and kept the same way, so a music or volume change makes no picture again.
- **Graphics chip.** Each chunk seeks into the recording on the chip 3 s early, keeps the frames' own times (-copyts)
  and cuts at the exact time: frame for frame the same as the processor at three points of the long validation
  recording (41–43 dB, best at offset 0; timing frames from the first kept frame instead was one frame out). A chunk
  falls back to the processor if the chip fails.
- **Kept where:** `storage/tmp/render-pieces/<edit id>/`; after each render only that film's pieces are kept, and the
  folder goes when the edit is deleted.
- **Measured** (Shorts 2, 64 s film; `tests/validation/render-pieces.test.ts`): first render ≈ 57 s (old ≈ 47 s
  with voice cleaning); nothing changed ≈ 5 s; one text panel reworded ≈ 9–14 s (1 of 9 chunks); music level ≈ 5–8 s
  (no picture); half a kept part cut out ≈ 11–17 s (2 of 5 chunks); colour ≈ 20–23 s (all but the end screen).
  Long validation film (140 s), first render: picture 50 s (old renderer 40–48 s).
- **Found on the way:** the old single-pass renderer's Shorts 2 validation film was frozen for its first 14.4 s
  (432 frames repeated, text stuck at its first letter, no logo) until the name plate ended. The new renderer's films
  play from the first frame.

## Uploads page (2026-12-11)

Sidebar → Uploads (`src/lib/library.ts`, `/api/library`). Every file the studio keeps, by category, with its size,
date and the edits that use it; Delete removes it from storage and from whatever points at it:
- **Raw recordings** (with the parts they were joined from): the recording row is marked deleted; edits using it can
  no longer be changed or rendered (a finished film stays). Parts another recording still uses stay.
- **B-roll**: taken out of its edit, as in the B-roll tab. **Finished films**: the edit is deleted too (2026-12-11,
  the user's choice), as deleting it on the Edits list does: its b-roll, thumbnail, Myth vs Fact files, and its raw
  recording unless another edit uses it. In a group, films go first; the edit's other selected files count as deleted.
  **Thumbnails**, **Myth vs Fact voices and photos**: taken off their edit (a voice's transcript goes with it).
- **Not used by any edit**: uploads that never became part of an edit, unfinished uploads, files left behind.
  An upload from the last few hours is marked (it may be in a New edit being filled in).
- **Working copies**: cleaned voices, saved film pieces (per edit), Myth vs Fact cards, cut-outs, faces: made again
  when needed.
- **Rename** (each row): a raw recording's or b-roll's name as the studio shows it (the file is not touched); a film,
  thumbnail or Myth vs Fact file takes its name from its edit, so it renames the edit (and the film's download
  name); an unused upload's file itself, keeping its extension ("Name (2)" if taken). Not working copies, unfinished
  uploads or uploads from the last few hours. Edits can also be renamed from the "…" menu on the Edits list.
- Only categories that hold something are shown (none at all: "No files yet").
- Deleting never waits for the renderer: storage and the database are looked at once per delete (one file or a
  group), and edits that lost a b-roll, thumbnail or Myth vs Fact file get their timeline built again afterwards,
  once each, in the background. (It used to load the renderer before deleting anything: in development its first
  compile takes over a minute, and a group re-listed storage for every file.)
- **Several at once**: a checkbox on each file and one per category (selects every file there that may be deleted);
  a bar at the bottom shows how many are selected and their size, and deletes them after one confirmation that names
  the raw recordings in use and the edits touched. Files that cannot go stay selected, with the reason; the rest go.
- Nothing can be deleted while its edit is being prepared or rendered (working copies: while any edit is). Brand files
  and the database are never listed; the server checks again that a file is one it lists before deleting it.

## Brand page (2026-12-11)

Everything films are made from is added, replaced or deleted here (`src/lib/brand/manage.ts`, `/api/brand/assets`,
`/api/brand/hospitals`). Changes apply to the next render.
- **Hospitals** are a list kept with the brand files (`storage/brand/hospitals.json`, starting from Kalyan, Mulund,
  Vashi, Raheja): add (full name, short name, the words that find it in a planning document, whether the corner logo
  stays over its end screen), change, delete (not while an edit uses it; its files go with it). Every hospital list in
  the app, the planning reader and the renderer read this list. A hospital without its logo or end screens is marked,
  and a render for it says which file to add.
- Per hospital: **logo** (any size, fitted to the corner box; replacing it clears its cached corner boxes; before,
  the cache was keyed by size and a replaced logo was not picked up), **Shorts and long end screens**, and the optional
  **testimonial end cards**.
- **Music (2026-12-11, the user's rule): films use two tracks only** (a third since 2026-12-16: Myth vs Fact's own).
  Every film except BG cut and Myth vs Fact: the background music
  (`storage/brand/music/Backgroundmusic.wav`, 3:00, looped if a film is longer); BG cut: its own (`bgcut_bgmusic`).
  The Sound tab offers just these and "No music"; a track chosen earlier that is not one of them gives the background
  music. Other tracks are listed on the Brand page as not used, to delete.
- **Music and sound**: add or delete tracks; BG cut's own music and the transition whoosh can be replaced or deleted
  (films then use the default track / cut silently). A new whoosh's loudest moment is measured so it sits on the cut.
- **Fonts**: add (saved under the font's own PostScript name, which the font roles look for; one of the same name is
  replaced) or delete; the table shows which parts of the film use a stand-in.
- **Templates and artwork** (title card video and window, name plate hexagon, "Part 2" background, Myth vs Fact
  background, title and question marks): replace only, and the same size in pixels, since they are placed by
  measured coordinates. Replacing Myth vs Fact artwork or the Part 2 background clears the cards made from it.
- Required files (a hospital's logo and end screens, templates) can only be replaced, so a render never finds one
  missing. **Doctors** sit second on the page, under Hospitals.

## Transcript on screen (2026-12-10)

Every caption and subtitle made from the transcript (BG cut, patient testimonial, Myth vs Fact) and the Transcript
card read cleanly (`src/lib/transcript-clean.ts`): filler sounds taken out (um, uh, er, erm, ah, hmm; not "like" or
"so", which can be real words), a word said twice in a row shown once, "i" as "I", a capital at the start of each
sentence, British spelling. Words keep their times. Done on this computer; sentences are not rewritten. The sound
is tidied from the transcript as heard (fillers and repeats cut, as before).

## British English (2026-12-09)

Fortis writes all its content in British English. Every text shown in a film is in British spelling: captions
and subtitles from the transcript (whisper spells the American way), the planning document's on-screen text, keywords,
bullets and title cards, the speaker's designation on the name plate, and Myth vs Fact question cards. Code:
`src/lib/british.ts`, applied where the text is read (`getEdit`, `recordingTranscript`, `mythSettings`), so the
editor screens show the same spelling as the film.

- tumour, anaemia, haemoglobin, paediatric, orthopaedic, anaesthesia, gynaecology, oesophagus, oestrogen, oedema,
  diarrhoea, foetus, leukaemia, ischaemic, hypoglycaemia, apnoea, caesarean, coeliac; colour, behaviour, favourite;
  centre, fibre, litre; hospitalised, organisation, realise (-ise); analyse, paralyse; counselling, travelled; grey,
  programme, ageing, defence.
- Unchanged: words the same in British (colorectal, laboratory, honorary, size, seize, prize, citizen, meter for a
  device), names, and slide labels (matched against b-roll file names). Spelling only: words, timing and punctuation
  stay as said.
- The stored transcript keeps whisper's letters (the word-timing step lines them up with the sound).

## Myth vs Fact (2026-12-07)

Sample: `public/brand/mythVsFactSample.mp4` (Fortis Hiranandani, 92 s, 30 fps). Artwork and raw recording:
`fortis_assests/Myth facts/` (copied by `scripts/import-myth.mjs`). Code: `src/lib/render/myth*.ts`.

- **Order**: intro card (doctor's photo, name, designation pill, reg. no., hospital; 3 s) → "Myth or Fact" title
  (3.33 s) → for each myth: question card, then the doctor's answer with subtitles → standard Shorts end screen.
  No name plate, no on-screen text panels, no bottom gradient. Corner logo throughout, cards included.
- **Intro** (measured again frame by frame, 2026-12-15; `PHOTO_PATH`, `TITLE_PARTS`, `TITLE_JOLT` in myth-cards.ts): the
  photo, a 227 px circle at (540, 772) with a teal ring, rises straight up from under the frame at full size with a
  vertical smear and settles by 0.8 s; the name (Poppins Bold 75, #0F6A63) fades in letter by letter from 0.97 s; the
  details come at 1.32 s and the pill (#00746E, Poppins Medium 31) at 1.35 s. At 2.53 s only the photo jumps up to 2.8
  times its size over the still page, hangs, and drops out below by 3.2 s, taking the name with it. The title comes
  together out of focus (circle from above, bubble from below, words from the sides), turns sharp at 3.53 s and lands
  with a jolt (split image) until 3.97 s.
- **Question card**: card 950 × 618 at (62, 572), r 44, teal gradient #8ED8CE→#C1E5E0 with a soft shadow; slides in
  from the right (0.43 s); the two white question-mark clusters slide in from either side; the myth (Poppins Bold 64, #0F675A, ≤ 870 px
  wide, two lines in the sample) fades in letter by letter from 0.5 s. Doctor → card is a straight cut; card →
  doctor is the light flash. A whoosh as each card slides in and as the intro dives into the title.
- **Question voice**: one recording of every myth read aloud (ElevenLabs in the sample); each card plays its piece
  from 0.35 s, as loud as the doctor, and holds 0.45 s after it (at least 2.8 s). Without a voice the cards play with
  music only.
  - **Matched by its words** (2026-12-10): the file is transcribed on this machine (whisper.cpp + the word aligner,
    kept beside the file as `<file>.words.json`), broken into readings at sentence ends and 0.3 s pauses, and each
    myth takes the run of up to three readings that shares most of its meaningful words (F-score ≥ 0.5). So the
    myths may be read in any order, extra speech ("Myth number one") is skipped, and a pause inside a myth does not
    split it. A piece runs from 0.05 s before its first word to 0.15 s after its last, never into the next word
    (the sample's Anika voice leaves only 0.1–0.2 s between myths). A myth not heard gets no voice and the Questions
    tab names it.
  - Transcribed while a new edit is prepared. A voice added or replaced later in the Questions tab is cut at its
    pauses at once (in order, as before) and the edit is rebuilt with the matched pieces when transcription finishes
    (≈ 1 min). Without whisper.cpp, pauses only.
- **Answers**: the doctor reads each myth, often several times, then answers. The answer is the longest stretch
  after a reading, up to the next myth's first reading. Readings are matched on the myth's distinctive words (a
  topic word every myth shares counts little) and start a sentence; one that adds a verdict ("…is absolutely not
  common") starts the answer. Paraphrased myths are not found: the Questions tab says so and takes times by hand.
  Talk to the crew after the last answer is left out. Tidy cuts apply inside the answers.
- **Planning sheet** (2026-12-09; `public/brand/Myth vs Fact - Sheet1.pdf`): a row per myth with the time the doctor
  reads it. On New edit its myths fill the myths box (editable); each answer runs from the end of the reading to the
  next row (the last, to the end of the recording). A row followed by under 2 s before the next is the opening line,
  not a myth. Myths typed or changed are found in the transcript as before. The Questions tab's "Use the planning
  sheet" fills an existing edit's myths the same way.
- **Sheet of questions** (2026-12-15): "C7470: 0:01-0:27 | Which Vaccines Should Adults Take? | Slide 1 (0:16-0:18)". Only
  the questions are given; each row's time is the whole answer (rows with slides timed inside them, or 10 s long on
  average), fitted to the transcript: a sentence the times cut is kept whole (up to 1 s), and the question is left out
  when it is read aloud first. The question voice, one file, is matched by its words as above. A time may name its
  camera file; a row without one is in the last file named. The files are joined in the sheet's order and their times
  moved to the joined recording (`src/lib/plan/clips.ts`), again when the recording's parts change. Files are matched by
  name, else (as many files as named) in order; rows of a missing file are not used and the edit says so.
- **Subtitles**: white Poppins Medium 51 on a near-black box at y 1585–1675, centred; 2–3 words (≤ 22 letters),
  a new one after punctuation, never across a card.
- **Subtitles on or off** (2026-12-15): the switch "Show the transcript on the video", on New edit and at the top of the Questions tab
  (`settings.subtitles`, on by default).
- **More references** (YouTube Shorts MtyBD0mvalE, YSF8tNOo92k, V5Hx3TR02AI, given 2026-12-10): the same template
  (intro, title, question cards, boxed subtitles), and all three cut to **full-screen b-roll during the answers** (2–4
  s each, subtitles stay on, corner logo hidden). B-roll comes from the planning sheet's slides, or, without any, is
  added by hand in the B-roll tab at recording times (as for BG cut and testimonials). A fourth reference
  (vSoPolstHnw) is a different style (myth on a yellow pill over the doctor, Shorts on-screen text, no question
  cards or subtitles): **ignored** (the user's decision, 2026-12-10), not a Myth vs Fact reference.
- **Doctor's photo**: uploaded on New edit or in the Questions tab; without one, a square from a frame of the
  recording (no face detection, so an upload looks better).
- **Speed**: card frames are drawn as raw pixels on resvg's worker threads and piped into FFmpeg over the still
  background; runs of identical frames are drawn once. Intro + title ≈ 15 s, each question card ≈ 3 s, kept and
  reused by later renders.

## BG cut (2026-12-07)

Sample: `public/brand/BgCutSample.mp4` (Fortis Hospital Mulund, 48 s, 25 fps, Breast Cancer Awareness). Code:
`src/lib/render/bgcut*.ts`, `src/lib/media/matte.ts`. Its fonts and look are its own, never mixed with the other
templates' (and theirs never borrowed for it).

- **Planning document: optional** (2026-12-09). BG cut has no on-screen text panels; its captions are what the
  doctor says. Without one, the whole recording is used (long pauses taken out) and there are no b-roll slides; with
  one, its cuts and slide numbers apply. The Film tab shows the **transcript** with recording times instead of the
  on-screen text table.
  - **B-roll without a planning document**: added by hand in the B-roll tab ("Add b-roll"): when it plays is a line
    of the transcript ("when the doctor says…") or typed times, then its video or photo. Its times are its own
    (saved as the b-roll's hand-set times; kept when its video is replaced). With a planning document, b-roll comes
    from its slides as before.
  - **Correcting captions**: a transcript line can be edited (a misheard word, a name). The edit keeps its own
    corrected copy (`settings.captions`); the typed words share the line's time, then each start is lined up with
    the voice again. Only the captions use it: tidying (fillers, retakes) still goes by what was said. "Back to what
    the doctor said" drops the corrections.
- **Order**: the designed poster (the edit's thumbnail, 9:16) for 4.9 s → the doctor, straight cut → standard
  Shorts end screen. No Shorts gradient, no on-screen text panels.
- **Doctor cut out**: Robust Video Matting (MobileNetV3, ONNX) on this computer through ONNX Runtime, on the Intel
  graphics chip (DirectML) or else the processor; nothing is uploaded. Worked out at 720 × 1280 (model downsample
  0.3) only for the stretches under b-roll; kept and reused. Model: `tools/rvm` (not in git).
  Edge: the mask's faint fringe made clear and its near-solid part solid (levels 70–215), pulled in 1 px and feathered
  0.7 px. (At 540 × 960, scaled up and softened 1.2 px, a band of the room showed round the hair, 2026-12-08.)
- **B-roll**: fills the frame from the top to y 1060, solid to y 700 then fading into the room; the doctor in front.
  Edge to edge: black bars baked into a clip or photo (a narrower picture exported padded with black) are found
  (FFmpeg cropdetect at three moments, the widest box kept) and cut off first, so no gap shows at either side. White
  or light grey bars too, and a portrait picture inside a landscape clip (the artery clip: 696 of 1920 px wide).
  Slides down from the top in 0.16 s (≈ 3 frames, as the sample's); leaves on BG cut's own light flash. Light
  flashes also on real jump cuts (1.5 s or more of the recording taken out), not on the small tidy cuts. No sideways
  slide.
  The editor's zoom and choice of which part shows (dragging the picture) apply inside the band; size and box
  position do not. The B-roll tab's preview draws the band, its fade and the clip's borders cut off exactly as the
  render does, with the doctor cut out (same model and edge) in front, at the middle of when the b-roll plays.
- **BG cut light flash** (sample 27.34–27.58 s, 25 fps; not the Shorts one): over 0.2 s a purple shade (#4A1F5C)
  creeps in from the right, an orange glow (#FF7A1F → #FFC08A) burns up the left edge and the picture lifts towards
  white; one frame of solid white on the cut; then a hard cut to the doctor, no glow after. Every film piece ends on
  the frame grid so the white frame lands exactly on the cut.
- **Caption timing** (sample 14–17 s, against forced-aligned word starts): each word is on screen one frame before
  it is heard ("come" 15.40, heard 15.45); the key word's small first frame comes two frames early, so it is full
  size as it is said. No word ever waits (the 0.35 s hold of 2026-12-07 was taken out on 2026-12-08: the editors want the words in
  time with the doctor). Phrases that would be up under 0.8 s are joined (up to four words, never across a full
  stop: "That is the reason", "So, let me"). The line clears 0.15 s after its last word, so pauses are bare.
- **Word times**: whisper's word starts are 0.1–0.3 s off either way, so each transcript is forced-aligned once
  (wav2vec2 base 960 h, ONNX, on this computer; `tools/align`, not in git): starts move to where each word is heard,
  within a frame; ends stay whisper's (the tidy cuts are tuned to them). Transcripts made before are aligned the next
  time a BG cut timeline is built.
- **Caption motion** (rebuilt from scratch 2026-12-08, read frame by frame from the sample at 25 fps, 5–21 s, and
  checked against a second reference, YouTube Short oPdOZJ5yues):
  - Each word comes in **whole**, at full size and colour, the moment it is said; the line **jumps** to re-centre (no
    slide, no fade-in).
  - The **key word** has one frame first at 60 % size and half see-through, just after the words already up, which
    have not moved yet ("That is" + a small dim "not" at 8.64 s); the next frame it is full and the line re-centres.
  - **Said words fade to ghosts** in lines that **start with the key word** ("Early stage", "Most Breast", "today,
    that"; in the second reference "Be fast. If", "eye means"): from 0.05 s after a word is heard, over four frames,
    to 22 % opacity, keeping its place. The last word stays whole, and the **yellow key word never fades** (the
    editors, 2026-12-08). Lines starting with small words never fade
    ("That is not true.", "So, let me tell", "a sudden"). (Fits 13 of the sample's 15 lines.)
  - The whole line goes **at once**, no fade-out.
  - **One big word per line, on one row** (the editors' choice, 2026-12-08). The second reference's several big words
    and two-row lines ("Be fast. If / there is") are not used.
  - Rendering: all the looks of all phrases are one picture track (a numbered picture per film frame, links to the
    few drawn), laid over the film once, so every one-frame look lands on its frame. Single overlays per look, and a
    timed list read through FFmpeg's fps filter, both lost or moved single frames.
- **Captions**: one to four words, each appearing as it is said, the line re-centred as each word arrives ("That",
  "That is", "That is NOT", "That is NOT true."), baseline y 1172. The phrase's key word (a "not" first, else its
  longest meaningful word) in **Georgia Bold 120 px, −6 %** letter spacing, yellow **#FBFF4E** (given by the editors, 2026-12-18; was #FBF85B measured on the
  sample: its heavy serif with the teardrop "a" and ball-ended "r"/"y"; "not" 189 px wide, "early" 281). Its punctuation is white at the same size
  ("early." with a 17 px white full stop). The others Times New Roman 58 px white, −5 % ("causes pain." 350 px wide, as in the sample). Spaces: 0.16 of the small
  size between small words, 0.12 into the key word, 0.03 out of it ("patients don't" nearly touch). Soft shadows
  well below the letters: key word 3 px right, 9 px down, blur 7, 65 % black; small words 2 / 4 px, blur 3.5, 55 %.
  (Times New Roman Bold with a tight hard shadow was used until 2026-12-08: thinner and narrower than the sample.)
  Checked 2026-12-08 by drawing the sample's own lines ("That is not true.", "most patients don't", "come to us
  early.", "Cancer causes pain.") on a frame of the sample and setting them against its frames: same letter shapes,
  sizes and places within a few pixels.
- **Name plate**: the Shorts name plate (hexagon), placed and timed as in a Short. The editors asked for it in place
  of the sample's green-ended strip (2026-12-07), the one thing BG cut takes from another template.
- **Music**: BG cut's own track, `fortis_assests/bgcut_bgmusic.mpeg` (61 s, looped if the film is longer), copied in
  by `npm run brand:import` as `music/bgcut_bgmusic.mp3` (manifest `bgcutMusic`). Used when the Sound tab is on
  Automatic; a track chosen there wins. Shorts and long videos never pick it. (2026-12-08, the editors' choice.)
  Level as in the sample: over the opening poster the music plays out, as loud as the doctor's voice (both −11.7
  LUFS in the sample), dropping to the bed (9 LU under the voice) in 0.1 s on the cut to the doctor; under the
  doctor it plays throughout, about 13–14 dB below the speech; up to full again on the end screen.
- **Logo**: the hospital's logo in the Shorts box since 2026-12-17 (was 370 × 162: 40 % larger than the sample's 264 × 116,
  the editors asked, 2026-12-10), lower-left corner rounded; hidden under b-roll and the poster.
- **Framing the doctor** (2026-12-10): as the sample, the face about 15 % of the frame tall with its top 31.5 % down
  (measured at nine moments). A recording with more room above the head is zoomed in (at most 1.6×) until the face
  sits that low, found by the face detector at five moments (the middle box). Done once when the recording is
  prepared (or at the first render of an older edit) and saved as the edit's framing; framing changed by hand in
  the Framing tab is kept.
- Not built from the sample: its campaign end card (pink information card); the hospital's Shorts end screen is
  used. Times New Roman and Georgia are read from Windows' own font folder.

## Patient testimonial (2026-12-07)

Sample: `public/brand/patient testimonials.mp4` (Fortis Hospital Mulund, 149 s, #VoicesOfRecovery). Code:
`src/lib/render/testimonial.ts`, `src/lib/media/face.ts`. Its fonts and look are its own.

- **Privacy** (the editors' rule): the patient's name is never shown and their face is blurred throughout, in their
  own footage and in b-roll (before/after photos, clips).
- **Name**: entered on New edit as "Patient's name" (never shown). Taken out of the subtitles wherever it is said,
  however the transcript spells it (same first letter, at most a quarter of the letters different), with a title
  before it ("Ms."); capitalised words straight after "I'm", "my name is" or "this is" are taken out even without a
  name given. "I'm Reshmi Dhyani, 24 years old." → "I'm 24 years old."; a sentence that was only the name goes.
- **Name cut out of the film** (2026-12-10, the editors): wherever the patient says their name it is cut from the
  sound and picture too, found the same way, with the pause either side. "My name is" / "this is" / "myself" go
  with it; "I'm" stays ("I'm 24 years old"); a sentence that was only the introduction goes whole.
- **Face blur**: Ultra-Light-Fast-Generic-Face-Detector (RFB-320, ONNX, 1.3 MB) on this computer, every frame
  (≈ 18 ms), on the picture as framed in the film. Each face is followed from frame to frame (smoothed) and stays
  blurred 20 frames after the detector last saw it (a turned head). The blurred area is an oval 1.5 × the face's
  width and 1.6 × its height, soft-edged; Gaussian blur of a 32nd of the picture's width. Model: `tools/face`.
- **Subtitles**: what the patient says, a sentence at a time (as in the long videos); a sentence too long for two
  lines splits into pages of two. Dark grey (#1C1C1C) Montserrat Bold centred in a white box of fixed size
  (x 127–984, y 1532–1647): two lines at 44 px (baselines 1574, 1627), or one line, shrunk to as little as 38 px
  rather than wrapping. None while b-roll fills the screen. No on-screen text panels, no name plate.
- **B-roll**: full screen, straight cuts, no whoosh. **Logo**: the Shorts box since 2026-12-17 (the sample's was 396 × 129), flush with
  the top right corner, also over the end card. No Shorts gradient.
- **Patient's name and hospital: optional** on New edit (2026-12-09). The hospital can be chosen later in the Film
  tab; the film is made only once it is (it picks the logo and end card).
- **Planning document: optional** (2026-12-09): the subtitles come from what the patient says. Without one, b-roll is
  added by hand in the B-roll tab ("Add b-roll", timed to a line of the transcript or typed times).
- **End**: the hospital's #VoicesOfRecovery end card (Mulund and Vashi have one) held 4.4 s; the others use their
  usual end screen.

## Patient testimonial told by the doctor (2026-12-09)

Sample: `public/brand/patient_testimonial_by_doctor.mp4` (Fortis Hospital Mulund, a sepsis case, 75 s, 25 fps). Code:
`src/lib/render/doctor-story.ts`. Edit type "Patient testimonial · doctor tells" (`testimonial-doctor`); the other one is now
"Patient testimonial · patient speaks". Built like a doctor Short, with its own "Stay tuned" card.

- **The editors' rules** (2026-12-09): the doctor is never blurred; nor, since 2026-12-16, is the b-roll (stock
  footage, not the patient): a "Blur faces" switch on each b-roll, off by default (`hideFaces`), is there for a real patient's photo; the patient's name is never shown;
  the doctor's Shorts name plate.
- **On-screen text** (2026-12-21, the user's choice): exactly the normal Short's: look, colours (first line white and second
  yellow, or bold words yellow), slide in, each text in one shot. Before, the sample's own: one colour a panel, Poppins Bold
  87. No subtitles of what is said (tried in Myth vs Fact's format the same day; the user did not want them).
- **Logo**: the Shorts box since 2026-12-17 (its sample's was 356 × 108), hidden under b-roll.
- **"Stay tuned for Part n"** (optional, Film tab; sample 66.16–70.04 s): a hard cut from the doctor to a light grey
  card with diagonal stripes (its background read from the sample by `brand:import`), the logo on it; "STAY TUNED FOR
  / PART 2" in Bebas Neue 147, black, comes in 0.64 s after the cut and settles over 1.2 s, growing from 30 %, its
  letters closing up and pale to black; 3.88 s, then the end screen.
- Same as the Shorts: Shorts gradient, name plate, b-roll and its cuts, light flashes, music, end screen.
- **Planning document: optional** (2026-12-09, as for BG cut and the patient-speaks testimonial). Without one,
  on-screen text panels are added in the On-screen text tab and b-roll in the B-roll tab ("Add b-roll": a line of the
  transcript or typed times); a b-roll that is not one of a plan's slides keeps its own times.

## Long patient testimonial · patient speaks (2026-12-14)

Sample: `public/brand/patient_testimonial_long.mp4` (Fortis Hospital Mulund, 1920 × 1080, 4:13). Code:
`src/lib/render/testimonial.ts` (TESTIMONIAL_LONG), `src/lib/patient.ts`. Edit type `testimonial-long`. Its looks are its
own; nothing is taken from the Short testimonial or the long doctor videos.

- **Privacy: a switch per edit** (the editors' choice, 2026-12-14; Film tab, "Patient's card"). Off by default: the
  patient's name is kept out of the card, the subtitles and the sound (cut, as in the Short), and their face is blurred
  in their footage and in the b-roll. On (the patient agreed): their name is on the card and in the subtitles, and
  nothing is blurred.
- **Patient's card** (sample 1.3–9.0 s, straight cuts): a white box x 116–960, y 870–1000; words centred on x 527 in
  Calibri (Windows' own font). Name 65 px on baseline 918; "From …" and "Treated by Dr …" 32 px on 957 and 991. Private:
  the two small lines alone in a shorter box. No card when neither line is given and the name may not be shown.
- **Subtitles**: what the patient says, a line at a time (the sample's phrases), white Poppins Regular 58 on baseline
  937, centred, in a black box at 50 % (y 865–967, 14 px either side of the words). None while the card is up or under
  b-roll.
- **Logo**: the hospital's usual long corner logo (the sample's white Fortis | IHH box), hidden under full-screen b-roll.
- **Ending**: the hospital's long #VoicesOfRecovery card (Brand page, "Testimonial end card (long)"), held 6.5 s, with
  nothing over it (it carries the Fortis logo itself); without one, the long end screen. The sample shows a photo of the
  patient with their doctors for 4 s before the card: for now, add it as the last b-roll.
- No name plate, no on-screen text panels, no title cards. Film from the patient's first word to their last.
- **Planning document: optional**: it adds b-roll slides and cuts.

## Long patient testimonial · doctor tells (2026-12-14)

Sample: `public/brand/patient_testimonails_long_doctor.mp4` (Hiranandani Hospital Vashi, 1920 × 1080, 2:15). Code:
`src/lib/render/doctor-story.ts` (DOCTOR_STORY_LONG). Edit type `testimonial-doctor-long`. Built like a long video,
with its own title card; subtitles as in the other long videos.

- **Name plate**: the hexagon long plate, as in the other long videos (the editors' rule; the sample's red and green
  lower third is not used).
- **Subtitles** (changed 2026-12-14, the editors' rule): the long video's own subtitles (font, size, box and pages as
  in "Long video" above), not the sample's heavy Montserrat ExtraBold lines in a black box. From the planning
  document's lines when it has them, else from what the doctor says, sentence by sentence (never redacted: these are
  the doctor's own words).
- **Title card** (sample 10.6–16.5 s): white spaced capitals, Montserrat SemiBold 68, centred on baseline 576, over the
  doctor dimmed to 78 %; a Fortis-green bar (#00A650, measured) slanting across the words; it fades in over 0.3 s. Text
  only: no slide picture, no template. The corner logo stays on.
- **B-roll**: full screen, logo hidden under it; faces shown unless "Blur faces" is switched on for the b-roll (as in the Short).
- **Ending**: the hospital's long end screen. No "Stay tuned" card (the Short's only).
- **Planning document: optional**: it adds the title card, b-roll and its own subtitle lines.

## Switches (2026-12-14)

A switch flips the moment it is clicked; the change saves in the background (`useInstantToggle`). Clicks save one after
another, in order; if a save fails the switch goes back and says why.

## Channel look: colour and lighting (2026-12-07)

Every new edit is graded towards the look of the Fortis Hospitals Mumbai channel's films (`src/lib/render/enhance.ts`
CHANNEL / channelLook, measured by `src/lib/render/look.ts`). Measured on the channel films we have (Shorts 1 and 2,
the long video, Myth vs Fact, BG cut; faces found by the face detector) and against the raw recordings behind three of
them. The editors deepen lifted blacks, leave whites alone, tone down rich skin colour and cool red skin; they never
make the picture darker.

- **Blacks** (new control, also a slider): tones between black (16) and skin (pivot 112) come down, most half way
  between, while black itself, skin and whites stay. A darkest tenth above 50 (raw recordings 52–57; the channel's
  films 33–48) is brought down to 75 % of itself. A bright room whose darkest tenth is above skin level is left.
- **Brightness**: only lifted: whites under 190 up to 205, a face darker than 108 up to 118 (the channel's faces are
  113–135); whites never past 245.
- **Skin colour strength**: brought into 12–34 (towards 30); raw recordings run ≈ 40.
- **Skin warmth** (V − U on the face): brought most of the way (60 %) back into 15–50; at most ±0.3 on the slider.
- Without a face found, the picture's own measurements (the earlier Enhance) plus the same Blacks.
- Measured when the edit is prepared and applied at full strength ("Channel look" 100 % in the Colour tab). The editor
  sets its strength (0–150 %), turns it off (0), or adjusts on top with Temperature, Exposure, Contrast, Saturation,
  Blacks and Smoothness. Edits whose colour was already set are not changed.

## Clicking words in the Cuts tab (2026-12-15)

- A click cuts or puts back that word only (Shift+click: every word from the last one clicked). Short words put back on
  their own are never taken out by another cut; only a bare sliver of silence under 0.3 s beside the new cut goes.
- Clicks made while a save runs are kept and saved after it.
- Words put back before the video's start or after its end move that start or end (`rangeForCuts`); clearing the cuts
  brings the old one back.

## Someone prompting off camera (2026-12-15)

The person who reads the question to the doctor is cut, in every type, with the silence around them (`findOtherVoices`,
media/audio.ts): stretches between the doctor's words in which only sound 10 dB or more under the doctor's usual level is
heard, half a second of it or more. Measured on 19 recordings: the doctor stays within 8 dB, the prompter was 10–22 dB
under. Shown as "Other voice" in the Cuts tab; "Tidy the speech" off keeps them. A phrase of two to four words three
times or more in a row in the transcript is whisper stuck, not a stammer: never cut.

## Speech in Hindi (2026-12-15)

Subtitles are English unless Hindi or Marathi is chosen for the edit (next section). The language of each recording is found when it is transcribed (whisper, three stretches;
Hindi when at least half are Hindi at 80 % or more; right on all 14 recordings tried). Hindi, and Hindi mixed with
English, is translated on this computer (whisper's own translation); before, it was transcribed as if English, which made
words up. "Transcribe again" in the Cuts tab finds the language again or takes it from the editor.

- Translated words are marked (`translated`): each sentence's time is shared among its words, the pauses left out. They
  are never lined up with the sound, and no fillers, repeats or false starts are cut from them: only pauses and voices off
  camera.
- The translation needs checking (heard: "influence of vaccine" for influenza). Lines are corrected in the Film tab (BG
  cut) or the Questions tab (Myth vs Fact); transcribing again drops the corrections.
- A recording under -24 LUFS is made louder for whisper only.

## Myth vs Fact: the doctor in the intro circle (2026-12-15)

As in the sample, the circle shows the doctor talking, without sound: 3.2 s from the first stretch of an answer long
enough, a square around the face in the film's framing and colours (`circleFromRecording`). The switch "Doctor talking in
the intro circle" (`settings.introClip`, on by default) off uses the photo given, else a still of the same.

## Myth vs Fact: only the doctor is heard (2026-12-15)

In the answers any voice but the doctor's is cut, however loud, with "Tidy the speech" on or off (the question cards keep
their own voice). Told by the voice, not the loudness (`media/speaker.ts`; CAM++ from 3D-Speaker, in `tools/speaker`, on
this computer): the voice heard most is the doctor's, and each sound between two pauses is compared with it. Measured on
nine recordings: the doctor 0.34-0.9, others -0.14-0.24 for sounds of 0.6 s or more; shorter ones are cut only when far
quieter than the doctor or beside the other person. A sound that
begins or ends 9 dB under the doctor for 0.4 s or more, right beside someone else's speech, loses that part: a prompter's
last words can run straight into the doctor's with no pause (vaccines film, 1:10). Kept with the recording (`analysis.speakers`). Not possible by
cutting: someone talking at the same moment as the doctor. Without the model, loudness is used as for the other types.

## Subtitles in Hindi or Marathi (2026-12-16)

Chosen for each edit, beside "Show the transcript on the video" (Myth vs Fact) or on the Transcript card in the Film tab
(BG cut, testimonials): `settings.subtitleLanguage`. Written from the recording as spoken, on this computer, the first time
it is chosen, and kept with it (`analysis.native`, media/native.ts). Each language keeps its own corrected lines.

- **Hindi**: Whisper large-v3-turbo (`tools/whisper/models`, 574 MB), two to three times the recording's length. English words
  stay in English letters. In pieces of 25 s at most, parted at pauses: on whole recordings it jumped 15 to 25 s at a time.
  Stretches left out, and phrases repeated four times or more, are heard once more.
- **Marathi**: Meta's Omnilingual ASR 1B (`tools/omni`, 1 GB), half the recording's length. Whisper, the largest included,
  misspelt it. No punctuation; English words come in Marathi letters. English subtitles are not reliable for Marathi
  speech, so its Marathi words are also the recording's transcript. Tried on public speech only, not yet on a doctor.
- Cuts by word (fillers, repeats) are never made from these words; pauses and other voices are.
- **Letters**: Poppins has them; each style takes the Poppins of its own weight. HarfBuzz joins them (render/devanagari.ts).
- **Private patients**: English only. Their name is found and taken out in English letters.

## Myth vs Fact: the doctor's voice and the music (2026-12-16)

- **The doctor is never lowered** (the user's rule). DeepFilterNet took the first word of an answer ("Generally") for
  noise and lowered it 20–27 dB, and soft word ends by 5–10 dB. Myth vs Fact now uses `keptVoice` (media/voice.ts):
  the original sound wherever there is speech, the cleaned one only in the gaps (in a noisy room, 65 % original).
- **No whoosh at b-roll cuts**: the sample has none there; ours covered the doctor's words. The title and each
  question card keep theirs.
- **Music**: the sample's own track (`Myth facts/01KJTNH2….mp3`, "Slam Dunk" by FLYIN), brand file `mythMusic`
  (`node scripts/import-myth.mjs fortis_assests music`), from 10.142 s in, one unbroken run.
- **Levels** (`MYTH_MUSIC`, render/music.ts; the sample's track taken out of its sound): opening 3.2 dB over the voice,
  at full from the first moment; under the questions and the doctor a steady 20 dB under (was 9); end screen 2 dB over.
  Down in 0.35 s at the first card, up in 0.75 s from the cut to the end screen; no fade-in, 0.3 s at the very end.

## How a film ends, and the Hindi transcript (2026-12-16)

- **Never in the middle of a sentence** (the user's rule; `finishSentence`, render/timeline.ts): the H1N1 edit's answer
  ended at 2:42.0 by its sheet, the doctor at 2:42.46. An end goes on to the sentence's full stop (English transcript) or
  to the pause that ends it (0.6 s or more), at most 8 s, never into the next answer or someone else's voice. Myth vs
  Fact: every answer, and cuts by hand that stopped at the old end go on with it. Others: the Start/End times over cuts
  made by hand and long scripts (the rest already ended in a pause).
- **A closing thank-you ends the film** (the user's rule, every type; `closingThanks`): 0.15 s after it, what
  follows is cut, words or silence. English, Hindi and Marathi. One that whisper wrote for silence does not count. Whisper lets a last "you." run on over the silence
  after it: it gets its real time first (`settleThanks`, render/thanks.ts), in the subtitles too. After cuts
  made by hand only silence goes, never words put back.
- **No silence at the end** (the user's rule, every type; `endWithSpeech`): the film ends 0.3 s after the last word, whatever
  set its end (planned time, the recording's end, cuts by hand). A noise under 1 s with no word in it goes too; longer sound stays,
  as it may be speech the transcript missed.
- **Hindi written in English** is made in pieces of at most 25 s parted at pauses: given whole, the last two sentences of
  that recording were lost. One or two words for over 6 s are a guess at a murmur and are left out.
- **The Cuts tab shows both** for speech in Hindi: the English, and the Hindi as spoken (`?spoken=hi`, kept as
  `analysis.native.hi`). Either can be clicked to cut; the Hindi words' times are the closer ones. It is written in
  the background after preparing, or when the tab is first opened. It changes nothing in the film's subtitles.

## Guard of Honour (2026-12-16)

Sample: YouTube e6iEzrDNgtc ("GOH Video 3", 115.9 s, 1080p50). Type `guard-honour`, 16:9. Code: `render/guard.ts` (timing, settings),
`render/guard-text.ts` (the box), `film.ts` (`dissolve`, `musicJob`), Tribute tab, `new-edit/guard-section.tsx`.

- **No one speaks**: no transcript, voice cleaning, name plate, b-roll, cuts tab or channel colour look. The recording is the ceremony's
  clips in order (its parts); the clips' own sound is never used.
- **Joins**: a straight dissolve of 0.6 s between clips and from the last clip into the long end screen (the sample has both
  dissolves and a few hard cuts; all ours dissolve). Each clip plays on 0.6 s past its cut, fading out over the next.
- **Clips**: all shown; with several, one over 15 s shows its middle 12 s (the sample's shots last 4–17 s). Part and on/off per clip in
  the Tribute tab, kept by the clip's file, so reordering keeps them.
- **Text**: Poppins Regular 50, #E6E3E4, solid black box with 38 px corners, its bottom at 966, rows 60 apart, at most two, set
  left; fades in and out over 0.6 s. The sample's seven lines are the standard ones, the first with the hospital's name. They are spread
  over the first 62 % of the film by reading time; a line can be given its own time.
- **Music**: the only sound, −13.3 LUFS, carried on over the end screen. Brand file `guardMusic` (`node scripts/import-guard.mjs`), the
  sample's own soundtrack for now; without it the film is silent, never the upbeat house track.
- **Planning document** (the user's format, 2026-12-16; `plan/tribute.ts`): a "Raw file" link, the tribute as paragraphs, the hospital's
  name as a signature (it picks the logo and is not shown). Each sentence is a line; one over 96 letters is parted at its natural
  pauses, short sentences side by side share a screen. No times, no words changed. Read on New edit or in the Tribute tab.

## Levels in Myth vs Fact, and b-roll at the end (2026-12-17)

- **Question and doctor at one level** (the user's rule; `levelVoice`, `matchQuestions`, media/voice.ts). Averages matched already, but the
  AI question voice had 10–15 dB more above 4 kHz, the doctor's level swung, and all questions shared one gain. Now: the doctor's level
  is evened out over about 2.4 s of speech (+6 / −4 dB at most); each question gets its own gain, measured through the limiter, and its
  top brought 60 % of the way to the doctor's (8 dB at most). H1N1 film: 4 questions and 4 answers within 0.6 dB.
- **B-roll last, then the end screen** (the user's rule, every type; `brollToTheEnd`): under 1.2 s of the doctor after the last b-roll, or
  before a question card, is covered by that b-roll, its last picture held if the clip is too short.

## BG cut: zooming in on the doctor (2026-12-17)

Read frame by frame from the Fortis channel's BG cut Short bMRDwMQGAXs ("Stroke Prevention", 49 s); the first sample
(`BgCutSample.mp4`) and eleven other BG cut Shorts have none. Code: `render/zooms.ts`, `film.ts`, switch in the Framing tab (`settings.zooms`).

- **Opening**: an even push-in from 100 to 120 % over the first sentence (there 6 s; ours 3–7 s), then a straight cut back.
- **Later**: the doctor at a steady 120 % for 1.8–3.6 s, coming in on BG cut's light flash as a sentence or phrase starts (or as a
  b-roll leaves) and going back with a straight cut as one ends; there at 8.0, 19.8, 25.6 and 30.0 s. At least 4 s apart.
- **Never under b-roll**, nor in the last 2 s. Logo, captions and name plate do not zoom. The point 50 % across, 45 % down stays put.
- Cut out of the recording itself before scaling, so a 4K shot stays sharp.

## Long videos: smaller name plate, one subtitle box; BG cut: a clean cut-out (2026-12-17)

- **Reference** for both: the channel's Breast Cancer film (Dr Tejas Vispute, screenshots from the user). These replace the long sample's
  plate size and its strip-a-line subtitles, for long videos and the long testimonial told by the doctor.
- **Name plate**: three quarters of its former size (scale 0.75, hexagon centre 349, 896, lowest point 995); name 35 px and details 21 px in
  the film, the white plate to about x 1000.
- **Subtitles**: Poppins Medium 36.3, lines 44.5 apart, one box (black, 60 %) round the page: centred, 16 px either side of the longest
  line, 68 px high for one line and 112 for two, its top always at y 858 (one line: 858–926; two: 858–970; was bottom-aligned before 2026-12-18). Two lines are set left inside it. A line may be
  1676 px wide, so the widest box stops 106 px from each side of the frame (reference: 100 left, 112 right).
- **BG cut cut-out** (`matte.ts`, `matte-edge.ts`): the mask at the film's full size; near the edge, pixels the colour of the room are cleared and
  the room's share is taken out of the rest (kept as the mask has it where doctor and wall look alike). Mask and picture are read on the
  film's own frames and timed by counting them: the mask file's whole milliseconds gave every third frame the mask before it, a pale
  line beside a moving head. About 0.3 s a frame the first time, kept after.
- **Corner logo at cuts** (all types): it never moves. The b-roll slides used to carry it along, smeared and mirrored; it is now laid over them,
  fading out over 0.2 s from the cut into b-roll and in again from the cut back (BG cut's b-roll too). At straight cuts (title cards,
  testimonials) it goes and comes with the picture. Between two b-rolls less than 0.8 s apart it stays away instead of blinking.

## Working offline; the hospital line; the question voice's pitch (2026-12-18)

- **Offline** (`src/lib/db/sync.ts`, `src/lib/net.ts`): the app always uses the database on this computer (storage/pgdata). Supabase
  (DATABASE_URL) is its online copy, used by this computer only: every change is noted (a trigger per table, `sync_outbox`) and sent
  when the server can be reached, every 15 s, oldest first. The first time a server is reached, the local copy is made the same as it
  (changes made offline kept; anything else only here saved in storage/backups first); an empty server is filled from here. The
  sidebar says "Saved online", "Saving n changes" or "Offline · n changes waiting".
- **Drive and Docs links offline**: New edit keeps them; the edit says it is waiting for the internet and downloads or reads them by
  itself, after a restart too. A planning document read later: its b-roll is added in the B-roll tab. Drive links added from inside
  an edit say the internet is needed.
- **Hospital line** (name plate, Myth vs Fact card): one of the hospitals always as its Brand page name ("Fortis Hospital, Kalyan",
  as the samples write it); any other line kept, out of all capitals ("FORTIS HOSPITALS, MUMBAI" → "Fortis Hospitals, Mumbai").
- **Myth vs Fact pitch**: the doctor's pitch (−3 to +3 semitones) and the question voice's (−6 to +6), in the Sound tab. "Match the
  doctor's pitch" measures both (median pitch of the speech) and sets the question voice to the doctor's as heard.
- **Normal Shorts, text colours** (Text tab, 2026-12-18): "First line white, second line yellow" (the samples; the default) or "All white,
  bold words in yellow" (the panel's Keywords, on any line).

## B-roll from a Canva download (2026-12-18)

- In Canva: Share → Download → MP4 video, "Download pages as separate files" ticked; Canva gives a zip, one file per page.
- New edit (B-roll section) or the edit's B-roll tab: "Add a Canva download". Pages are put in page order (the last number in each
  file's name), page 1 on the first b-roll slide, page 2 on the second, and so on; a long video's title card pictures are left out.
  On New edit each row can still be changed; in the B-roll tab the pages replace those slides' clips (asked first).
- A page where nothing moves (Canva makes a picture page a few seconds of video) is kept as a picture (its middle frame), so its
  b-roll can be any length. A page with movement, an animation included, stays a video. Left-over pages or slides are named.
- Code: `src/lib/media/canva.ts` (unpacking, still pages), `src/lib/plan/canva-match.ts` (page order, slides).

## Shorts headings not said word for word (2026-12-18)

A heading the doctor does not say in its own words ("Avoid Screens Before Bedtime" for "Number two, stop using your
mobile phone") gets a guessed time from the headings around it. That guess now starts at the beginning of a spoken
phrase, never while the heading before is still being said. When the heading after it is heard straight away (often the
same point said once), that one waits until the first can be read. The heading's b-roll follows its text, so it no longer
comes early.

## BG cut: the cut-out is started early and kept (2026-12-18)

The doctor's cut-out is kept in 10-second pieces of the recording (src/lib/media/matte-pieces.ts), each worked out once
for a framing. It starts in the background 4 s after the edit is ready, and again after each change (cuts, b-roll,
framing): b-roll stretches first, then the rest of the kept speech. A render puts each b-roll's cut-out together from
the pieces, so moving a b-roll or changing the cuts redoes nothing already done; only new framing needs new pieces.
Pieces are worked out one at a time; a render's go first.

## Subtitles always in English (2026-12-18)

The user's rule: the transcript is shown as the doctor said it, but the subtitles are always English. This replaces the
Hindi or Marathi subtitle choice of 2026-12-16, which is gone from the Film and Questions tabs.

- Speech in Hindi or Marathi (and either mixed with English) is translated into English on this computer (whisper) and
  that English is the transcript and the subtitles. Marathi is now found too (three stretches, as Hindi); the translated
  words carry `from: "mr"`. Marathi words no longer replace the transcript.
- The Cuts tab shows both: "English (translated) · used for the subtitles", and the words as spoken (Hindi or Marathi,
  `analysis.native`), written in the background after preparing. Either can be clicked to cut.
- An edit set to Hindi or Marathi subtitles before uses its English corrected lines (`captionStash.en`), else the
  transcript. A recording whose transcript was written in Marathi letters needs Transcribe again › Spoken in Marathi.
- The Marathi translation is whisper's small model; it has not been tried on a Marathi doctor yet.
- **Hinglish** (2026-12-18): a recording taken for English is listened to piece by piece (at most 25 s, parted at
  pauses); pieces whisper is 80 % sure are Hindi or Marathi are translated and replace the English guessed there; the
  English pieces keep their exact word times. Mostly Hindi with English words is taken as Hindi and translated whole, as
  before. Hindi words inside an English sentence are heard as English and stay. Checking adds about 20 s for a
  three-minute recording; tried on a made-up English-then-Hindi file and on a long English recording (nothing
  translated).

## Start and end by a word (2026-12-21)

The Start and end card takes a time ("1:05", "65") or words said in the recording ("appendix"), found in the transcript
(English, else as spoken; src/lib/find-words.ts), nearly the same words when not said as typed. Said more than once: the first
place for the start, the last for the end, the others offered under the box. A start chosen by a word is not moved to a pause
nearby (it begins 0.1 s before the word); an end still runs on to the end of its sentence. `settings.range.startWord` / `endWord`.

## From Uploads (2026-12-21)

A recording, a recording's extra part, a b-roll or a title card picture can be a file already in the studio (recordings and b-roll
of other edits, uploads not used yet): `src/lib/stored.ts`, picked in `stored-picker.tsx`. It is linked, not copied, so it takes no
extra space and each edit keeps its own when another is deleted.

## Shorts text in time with the doctor (2026-12-21)

- A heading not said word for word is placed by any telling word of it that is heard between its neighbours ("sign of underlying
  malignancy" for "Blood In Urine May Indicate Malignancy"), from the start of that point (`weakHeading`, align.ts); only without
  one is its time guessed.
- Its b-roll comes with it, however the time was found. A row with one slide shows it with the row, not at a thing the row lists.
- "Centre OST: Slide 1" names the title card's picture; its words are the row's text (`withSlideTitles` puts right edits read
  before 2026-12-21). A mistyped time ("3-:15-3:19") starts its own row. A line never starts in the words of the line before.

## BG cut: the cut-out made faster (2026-12-22)

Measured on a 4K BG cut recording, the cut-out took about 0.47 s a frame; now 0.13 s (a 10 s piece: 2¼ min → 36 s), the
same cut-out to the pixel (tests/media/matte-speed.test.ts). Frames are put together once as they arrive, only the model's
outputs that are used are fetched, and the edge is cleaned in worker threads (cleanEdge holds everything it uses) while the
model works on the next frame. Cut-outs of other edits made in the background wait while a film is being made.

## Preview while editing (2026-12-22)

Beside the editing tabs on the edit's full page ("Full screen with preview" in its side panel, which stays as it was): 6 s of the film round the moment being worked on, made as the
film is made (`renderEdit` with a window, `renderFilm` only the chunks it falls in, at half size), so it looks and sounds as
the finished video will. Clicking a text panel, a b-roll slide or a word in the Cuts tab moves it there; a slider picks any
moment; it is made again 1.5 s after each change. The chunks it makes are the film's own and are kept, so the render after
uses them. A render waits for a preview being made (src/lib/preview.ts).

## Calmer BG cut zooms, no broken words, the doctor's own voice (2026-12-22)

From "Stroke Can Change Your Life In Minutes": too much zooming, a jerky moment at 0:32–0:34 and a voice that broke up.
- **Zooms** at least 10 s apart (was 4 s: six in 78 s, now three), and never with a cut in the speech inside one or just
  before it (the one at 0:32 started 0.1 s after a jump cut and had two more inside it).
- **Fillers** are not cut where that would leave a word on its own shorter than 0.55 s ("er, then er, any er, facial" had
  become 0.3 s scraps); someone else's voice and repeats still go.
- **The voice**, every type (was Myth vs Fact only): only the gaps are cleaned; while the doctor speaks the recording is used,
  with some of the cleaned sound in a loud room. In this recording (room noise about −27 dB) the cleaning had lowered a
  quarter of the doctor's speech by 12 dB or more.

## Ask the Expert (2026-12-22)

Reference: youtube.com/shorts/BzHFqOcCPG8 (Fortis Hiranandani, 83 s). Code: `src/lib/render/ask-expert.ts`.

- **A normal Short** in every look (two-line heading white then yellow, hexagon name plate, full-screen b-roll with the
  logo hidden, corner logo, hospital end screen), except how it opens.
- **The question first**: a second voice (higher than the doctor's, ≈ 242 Hz against 155 Hz in the reference) asks
  the question while the doctor sits and listens; the question is the two-line heading over that shot (0.2–2.85 s in
  the reference), then the doctor answers. One question a Short (the user's choice).
- **The voice** is uploaded (the user's choice: e.g. ElevenLabs), on New edit or later in the Sound tab; its silence before and after is
  measured once and left out. It plays from 0.2 s into the shot, ≈ 2 dB under the doctor (the reference: ≈ 2.5 dB),
  its top softened towards the doctor's as in Myth vs Fact, with the same "Question voice pitch". The doctor is not
  heard under it.
- **Planning sheet**: the row whose b-roll column says "Voiceover to be used" is the question (without one, the first
  row). Its time is the shot of the doctor listening: as long as the voice needs plus 0.65 s (from the row's start;
  from its end backwards when the voice is longer than the row), kept whole (no tidy cuts in it); the rest of the row
  is left out and the answer starts at the next row. No b-roll or name plate over the question. Without a voice yet,
  the row plays as planned with the recording's sound, and the edit says so.
