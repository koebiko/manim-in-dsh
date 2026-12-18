# Usage in Chat

Ask for something in a session (for example "draw a unit circle with Manim"); the AI calls `manim_card` to precheck the code and register it locally. Once precheck passes, the model writes a small fence (its body is the card reference) into the final answer, and the card appears right there in the answer body. Before the tool returns, the code is prechecked: syntax errors, undefined names, unsupported constructs, merged-beat conflicts (causally ordered actions folded into one `self.play`), full-screen redraws (rebuilding the whole set of objects each step and cross-fading old and new like flipping slides, or clearing the stage and rebuilding it) and ghosting (fading out an old shape while fading in a new one at overlapping positions in the same `self.play`) come back to the model, which corrects them within the same turn; nothing is written into the final answer unless precheck passed.

## Playback rules

Several cards may exist in the chat stream at once, and playing all of them in full is expensive, so full playback happens only in these cases:

| Case | Behaviour |
| --- | --- |
| A newly generated card first enters the viewport | Plays through once |
| Any later remount (switching back, refreshing, scrolling away and back) | Lands directly on the final frame, no replay |
| Cards in historical sessions | Do not play; show the final frame |
| Several legacy work-process cards from one batch (old sessions) | Only the last one plays in full |
| Several fence cards in one final answer | Each plays once, top to bottom |
| Scrolled out of the viewport | The canvas is kept; when more than 8 canvases are active they are reclaimed from farthest to nearest relative to the reading position |

::: warning The playback chance is consumed exactly once
Scrolling out of the viewport after entering the playback queue, or pausing / interrupting after playback starts, spends the chance — viewing the card again shows the final frame, not a replay from the beginning.
::::

## Manual playback and speed

The play button in the top bar changes with the state:

- **▶** (idle): play in full. Takes precedence over all the automatic rules above.
- **⏸** (playing): pause on the current frame, freezing the picture — waits stop their clocks too.
- **▶** (paused): resume from where it stopped and play to the end.

The speed pill next to it (showing the current rate, e.g. `1×`) opens 0.5× / 0.75× / 1× / 1.25× / 1.5× / 2×. It lives on every card's own top bar and takes effect immediately on the current playback (and later manual plays on this card); the chosen tier is remembered for later cards and after a refresh.

Interrupted cards (the turn was stopped) do not render by default; press ▶ to start. Every canvas on a page shares one execution queue, so two canvases never play at the same time.

## Viewing the code

The Python source can be read on the card and copied out to the AI for further adjustment.

## Exporting a video

The download button in the card's top bar opens a two-row menu — one row per path. Each row's caption says both what it does and why it is greyed out. **Both rows carry a submenu**: hover the row (or press `→`) to open the quality tiers, and picking one starts the export at that quality.

| Option | Produce | Requires | Best for |
|---|---|---|---|
| **Native render** | mp4 in your Downloads folder | `python3` / `manim` / the manim module / `ffmpeg` installed locally | Release quality, mp4 |
| **Web export** | webm or mp4 (chosen by the browser) in your Downloads folder | This browser supports WebCodecs or MediaRecorder | A fallback when nothing is installed locally |

**Quality tiers** (in the submenu; the choice is remembered and applies to later cards too):

| Tier | Native render | Web export |
|---|---|---|
| Cheapest | Draft 480p · 15fps | Smooth 720p · 30fps (**Web default**) |
| Middle | Standard 720p · 30fps | Standard 1080p · 30fps (same picture, half the frames) |
| Default | High 1080p · 60fps (**native default**) | High 1080p · 60fps (smoothest, slowest) |
| Finer | Ultra 1440p · 60fps (noticeably longer) | — |

The two defaults deliberately differ. A native render runs as a local process, does not hold this page hostage, and its output usually ships somewhere — so it defaults to High. A Web export computes and encodes every frame on the spot, so each tier up costs several times the wait, while slightly softer and slightly fewer frames are nearly invisible in a short teaching animation — so it defaults to the fast one; anyone who wants sharper picks a tier up and pays that cost knowingly.

- **Native render** hands the source to the local manim CLI for a real render, so frames and formula typesetting are stock Manim; the tiers are manim's own `-ql` / `-qm` / `-qh` / `-qp`. When something is missing the row is greyed out and its caption lists exactly what; `latex` and `dvisvgm` are only needed by formula constructs and are not prerequisites.
- **Web export** uses the core package's frame-by-frame exporter: it collects the animation into a timeline, **temporarily resizes the canvas to the selected tier**, then renders each frame with `seek(t)` and encodes it — **no real-time playback**. The output carries exactly the chosen resolution and frame rate (bitrate follows pixels and frame rate), so detail is sharper than what the card shows, the frame rate is steady, the cost is largely independent of animation length, and page stutter does not show up in the output. `seek` resets every timeline animation and interpolates it, so `Create` / `Transform` / `FadeIn` are exact frame by frame; **updaters that only accumulate `dt` and were never scheduled on the timeline do not advance**, and look frozen in the export — write those as timeline animations (e.g. `self.play(obj.animate.shift(...))`) if you need them exported.
- Exporting first re-runs the code on this card's scene (cleared before it starts), so two sets of objects never stack; the price is that the card is left on the last collected frame rather than the final state.
- "1080p" is not a 720p canvas stretched up: the encoder is configured for the real pixel count. Upstream configures AVC at a level that only covers 720p, so the core package raises the level for the duration of the export (1080p30 → Level 4.0, 1080p60 → Level 4.2); the result plays and shares normally.
- After a native render, the path can be hovered and clicked for "Show in folder"; a web export is a browser-side file with only a name, dropped straight into Downloads.
- Native-render records persist: after a page refresh the card still shows the last exported file, and it says so honestly when that file has since been deleted.
- What to install and how to check it item by item: see the [configuration section](/en/guide/config#local-environment).

## When nothing can be drawn

On a render failure the card shows manim's original error message at the bottom. If a hard environment condition really is unmet, the card adds one actionable line — the same verdict the "Browser runtime" card in the configuration section reads. Per-item states are in [Configuration](/en/guide/config#browser-runtime).
