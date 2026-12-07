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
- White box flush with the top-right corner: **x 630–1080, y 0–122** (450×122).
- Inside it, the logo artwork at **scale 0.296** of the 1414×463 asset. The Fortis mark starts at x 636,
  y ≈ 40; IHH ends at x 1033.
- Shown on the speaker shots for the whole film. **Hidden while b-roll is full screen** and on the end screen.

### Bottom gradient
- Black gradient over the picture (speaker and b-roll alike, not the end screen): opacity 0 at
  **y ≈ 1110**, rising linearly to **≈ 0.9 at y 1920**. Measured on a white wall: 253 → 183 (y 1380)
  → 109 (y 1620) → 59 (y 1800).

### On-screen text (OST)
- Two lines, centred on **x ≈ 547** (not 540). Line 1 white, line 2 yellow **#FBDD03**. No box, no outline.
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
- Animation: **slides in from the right** over ≈ 0.5 s (9.4 s: x 737–1079 → 10.0 s: in place), then
  holds. Exit is a cut with the shot change.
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
- Hospital logo in a white box flush top-right: **x 1408–1920, y 0–178** (512×178).
  Fortis | IHH logo (Kalyan, Mulund, Vashi): **448×140** box, as on the channel's Kalyan/Mulund films
  (≈ 400–455 × 125–140); 512×178 looked too big (2026-12-04). Kalyan and Mulund keep it on the end screen too.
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
- Left: headline in **Bebas Neue**, 3 lines, black with the keyword in **red** ("UNDERSTANDING / WHAT IS /
  PMOS"). Image box: the slide image.
- Shown ≈ 7.5–13.5 s, hard cut in and out (with a blur at the exit).
- The headline text differed from the document ("PMOS or PCOS" in the document).

### Subtitles
- Full spoken text from the document, as 1–2 line captions, **left-aligned** in a box.
  Each line on its own box starting at x 148 (text from ≈ 162).
- **A sentence is never broken across pages** (Fortis, 2026-12-04: "a sentence should be seen completely on the
  screen"). Whole sentences share a page while they fit in two lines; one sentence too long for two gets a page of
  three (the box grows upwards, bottom edge fixed); only a sentence too long even for three is split, at commas.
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
    motion blur over the whole frame, text and logo included. The outgoing shot smears for 2 frames, the
    incoming one arrives offset to the right and settles over ≈ 0.2 s (Shorts 2: 5.72, 7.96, 31.18, 33.0,
    42.44, 44.4 s; long: 52.2 s). With it, a whoosh centred on the cut: a full-band noise burst ≈ 0.2 s long,
    a bright hiss: over the sound around it, ≈ +7 dB at 2.8–5.6 kHz, ≈ +20 dB at 5.6–11 kHz, ≈ +13 dB above 11 kHz,
    nothing below 2 kHz. We play `Fortis Background Music/Transition Complex 14.wav` (loudest at 0.24 s, placed on
    the cut), shaped to that: high-pass 4 kHz, +14 dB treble at 9 kHz, 5 dB over the voice's loudness. Shorts 2
    render: +18.6 / +12.8 dB in the top two bands against the sample's +20.3 / +13.2.
  - **Doctor → doctor where speech was cut out (jump cut):** straight cut, no effect, no sound (2026-12-03)
    (Shorts 2: 1.2, 17.3, 28.4, 35.1, 40.2, 46.1, 54.7 s; Shorts 1: 12.3, 17.9, 24.8, 30.6, 44.0 s).
    The long sample keeps its jump cuts straight.
  - Supersedes the 2026-11-24 decision (flash at b-roll cuts, straight cuts elsewhere), changed on request to
    match the samples (2026-11-25). The transition sound can be switched off per edit in the Sound tab.
- **Long:** the music carries on at bed level through the end screen (≈ −24 dB), no swell.
- Tracks: `fortis_assests/Fortis Background Music/` (22 tracks, 12 s – 3:08; several come in Short /
  Medium / Main lengths). Which tracks the samples used could not be identified: a fingerprint match failed
  even on a test mix, so that result proves nothing either way. The editor picks the track per film.

## Planning documents (actual format)
- **Shorts:** a table. Columns: time range | on-screen text | b-roll slide(s). Rows "Cut This part" mark cuts.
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
| Name on plate, title card headline | Bebas Neue | `public/brand/fonts/` (free, OFL) |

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
- **No text with the name plate.** While the plate is on screen no text panel shows. Text under it first waits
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

## Tidying the speech (from the transcript)

On by default; switched off in the Cuts tab ("Tidy the speech"). Works on the parts the planning document keeps.

- **Long pauses:** a silence over 0.7 s is shortened to 0.35 s (0.2 s after the last word, 0.15 s before the next),
  the gap the Fortis editor leaves between sentences. A pause in which whisper heard a word is left alone.
- **Fillers:** "um", "uh", "er", "hmm" and similar are cut with the silence around them. "Like", "so" and "you know"
  are not cut: they are often real words.
- **Repeats:** a word or phrase (up to six words) said twice in a row loses its first go. Words often doubled on
  purpose ("very very", "that that") and numbers read digit by digit are kept.
- **False starts:** a broken-off word ("hyper- hypertension") is cut.
- Whisper is prompted with a sample that contains fillers, so it writes them down instead of tidying them away.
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

## Myth vs Fact (2026-12-07)

Sample: `public/brand/mythVsFactSample.mp4` (Fortis Hiranandani, 92 s, 30 fps). Artwork and raw recording:
`fortis_assests/Myth facts/` (copied by `scripts/import-myth.mjs`). Code: `src/lib/render/myth*.ts`.

- **Order**: intro card (doctor's photo, name, designation pill, reg. no., hospital; 3 s) → "Myth or Fact" title
  (3.33 s) → for each myth: question card, then the doctor's answer with subtitles → standard Shorts end screen.
  No name plate, no on-screen text panels, no bottom gradient. Corner logo throughout, cards included.
- **Intro**: photo in a 227 px circle at (540, 772) with a teal ring, swoops up from the bottom left in 0.5 s; name
  (Poppins SemiBold 76, #0F6A63) fades in letter by letter 0.85–1.6 s; pill (#00746E, Poppins Medium 31) and
  details (Poppins SemiBold 30) fade in from 1.2 s; at 2.45 s the camera dives into the photo with a blur into the
  title, which zooms in out of a blur and gives a small bounce.
- **Question card**: card 950 × 618 at (62, 572), r 44, teal gradient #8ED8CE→#C1E5E0 with a soft shadow; slides in
  from the right (0.38 s); the two white question-mark clusters pop in; the myth (Poppins Bold 64, #0F675A, ≤ 870 px
  wide, two lines in the sample) fades in letter by letter from 0.5 s. Doctor → card is a straight cut; card →
  doctor is the light flash. A whoosh as each card slides in and as the intro dives into the title.
- **Question voice**: one recording of every myth read aloud, in order (ElevenLabs in the sample). It is split at
  its pauses (silence under −40 dB for 0.3 s or more); each card plays its piece from 0.35 s, as loud as the
  doctor, and holds 0.45 s after it (at least 2.8 s). Without a voice the cards play with music only.
- **Answers**: the doctor reads each myth, often several times, then answers. The answer is the longest stretch
  after a reading, up to the next myth's first reading. Readings are matched on the myth's distinctive words (a
  topic word every myth shares counts little) and start a sentence; one that adds a verdict ("…is absolutely not
  common") starts the answer. Paraphrased myths are not found: the Questions tab says so and takes times by hand.
  Talk to the crew after the last answer is left out. Tidy cuts apply inside the answers.
- **Subtitles**: white Poppins Medium 51 on a near-black box at y 1585–1675, centred; 2–3 words (≤ 22 letters),
  a new one after punctuation, never across a card.
- **Doctor's photo**: uploaded on New edit or in the Questions tab; without one, a square from a frame of the
  recording (no face detection, so an upload looks better).
- **Speed**: card frames are drawn as raw pixels on resvg's worker threads and piped into FFmpeg over the still
  background; runs of identical frames are drawn once. Intro + title ≈ 15 s, each question card ≈ 3 s, kept and
  reused by later renders.

## BG cut (2026-12-07)

Sample: `public/brand/BgCutSample.mp4` (Fortis Hospital Mulund, 48 s, 25 fps, Breast Cancer Awareness). Code:
`src/lib/render/bgcut*.ts`, `src/lib/media/matte.ts`. Its fonts and look are its own, never mixed with the other
templates' (and theirs never borrowed for it).

- **Order**: the designed poster (the edit's thumbnail, 9:16) for 4.9 s → the doctor, straight cut → standard
  Shorts end screen. No Shorts gradient, no on-screen text panels, no name plate.
- **Doctor cut out**: Robust Video Matting (MobileNetV3, ONNX) on this computer through ONNX Runtime, on the Intel
  graphics chip (DirectML) or else the processor; nothing is uploaded. Worked out at 540 × 960 (≈ 43 ms a frame) only
  for the stretches under b-roll, scaled up and softened 1.2 px; kept and reused. Model: `tools/rvm` (not in git).
- **B-roll**: fills the frame from the top to y 1060, solid to y 700 then fading into the room; the doctor in front.
  Slides down from the top in 0.3 s; leaves on the light flash. Light flashes also on real jump cuts (1.5 s or more
  of the recording taken out), not on the small tidy cuts. No sideways slide.
- **Captions**: one to three words, each appearing as it is said, centred as the whole phrase will be (words never
  move), baseline y 1172, with a soft shadow. The phrase's key word (a "not" first, else its longest meaningful word)
  in Times New Roman Bold 122 px, yellow #F3EF72; the others Times New Roman 46 px white; both set tight (−3 %).
- **Name strip**: white name bar (y 1520–1578, name Poppins Bold ≈ 50 px #22A65A) over a light grey details bar
  (1578–1640, Poppins SemiBold ≈ 23 px), x 145–940, green ribbon ends. Opens: the ends grow at the middle (0.3 s),
  then travel out (0.6 s); closes the other way (0.5 s + 0.2 s). Placed where a Short's name plate would be; its
  times are set in the same name-plate editor.
- **Logo**: the hospital's logo in a small white box, 264 × 116 at the top right, lower-left corner rounded; hidden
  under b-roll and the poster.
- Not built from the sample: its campaign end card (pink information card); the hospital's Shorts end screen is
  used. Times New Roman is read from Windows' own font folder.
