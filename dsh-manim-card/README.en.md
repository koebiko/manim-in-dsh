# dsh-manim-card

[中文](./README.md) | English

A capability for DeepSeek Harness: **the AI writes Manim code in the session, and the animation card lands inside the final answer** — play it, read the code, export a video. The `manim_card` tool prechecks the code and registers it locally, then the model writes a small fence into its final answer; the card lives at that spot instead of being tucked inside the folded work process.

The code runs in the browser and its runtime ships with the plugin, so **rendering needs no local Python** and no external service. Video export has two routes: if Manim is installed, your local Manim renders an mp4; if not, the export runs frame by frame in the browser (see below).

> **Lineage and credits**: this plugin (card UI, precheck, in-browser rendering and the two export routes) inherits from [snowowowo/dsh-manim-card](https://github.com/snowowowo/dsh-manim-card) (MIT); the rendering engine is the core package [snowowowo/manim-live](https://github.com/snowowowo/manim-live) (MIT). On top of that, this repository adds the fence card (rendered in the final answer), playback speed with pause/resume, and three dry-run audits (merged-beat conflict, full-screen redraw, ghosting); the directorial rules (`references/manim-direction.md` at the repository root) borrow from [siddhartha-yz/cs336-lecture-animation](https://github.com/siddhartha-yz/cs336-lecture-animation).

![A Manim animation card in the chat stream: title row, canvas, three buttons on the right](./docs/shots/card-preview.png)

> Documentation lives in `docs/` (Chinese and English, VitePress): installation, using it in a session, configuration surface.

## Highlights

- **The card lives in the final answer**: one title row, one canvas, buttons on the right — play / pause, playback speed, view code, export video (which opens two routes). The fence in the final answer triggers the card, so it stays out of the folded work process; playback stops on the final frame instead of starting over.
- **Playback you can steer**: pressing play again while it runs pauses at the current frame, and pressing again resumes from there; every card's top bar has playback speed tiers (0.5×–2×) and remembers the chosen tier.
- **Check first, then present**: before the code is handed back, it runs once in a real interpreter. Syntax errors, unsupported constructs, merged-beat conflicts (causally ordered actions folded into one `self.play`), full-screen redraws (rebuilding the whole set of objects each step and cross-fading old and new, like flipping slides) and ghosting (fading out an old shape and fading in a new one at overlapping positions in the same `self.play`) go straight back to the model and get fixed in the same turn; only prechecked code may be written into the final answer's fence.
- **No local Python needed**: execution happens in the browser, and the runtime ships with the plugin.
- **Playback with restraint**: only a freshly generated card actually plays once; remounts and cards from earlier sessions go straight to the final frame. Pressing play yourself overrides every automatic rule.
- **Two export routes, so anyone can export**: with Manim installed, the manim CLI renders a real mp4 (1080p); without it, export falls back to frame-by-frame in the browser (seek the timeline frame by frame, then encode — webm or mp4 depends on the browser), which keeps the frame rate steady and never plays in real time. Each row has a quality submenu: local defaults to HD 1080p60, web defaults to smooth 720p30 (each step up in frame-by-frame encoding costs multiples of the time, so the user picks). Each row states its own requirements, so whatever is missing is obvious; per-item detection of the local environment lives on the plugin detail page.

## Installation

This repository keeps the plugin under `dsh-manim-card/` (the fork copy is folded into this repository). Pack it in the plugin directory first:

```bash
cd dsh-manim-card
pnpm pack                       # produces dsh-manim-card-0.3.0.tgz
```

Then install that tarball from the host's plugin manager; with the CLI, name the profile (e.g. `web`):

```bash
dsh plugin --profile web add ./dsh-manim-card-0.3.0.tgz
```

Refresh the host page after installing: "Manim Card" appears on the Plugins page, and its detail page carries this plugin's configuration surface. The first render fetches the runtime assets once (about 13 MB); after that it works offline.

## Using it

Say "draw a unit circle with Manim" in a session, and the card appears in the final answer. For the details, see [Using it in a session](./docs/en/guide/usage.md).

## Development

The stack, directory layout, workflow and test split are documented under [Development](./docs/en/dev/index.md).

```bash
pnpm install
pnpm build      # produces client.js
pnpm test       # unit tests (the offline tier)
pnpm docs       # local docs site
```

## License

Released under **MIT**; the full text is in [LICENSE](./LICENSE).

The runtime assets shipped with the package and the third-party components inlined into the build artifacts keep their own licenses — see [THIRD-PARTY.md](./THIRD-PARTY.md).
