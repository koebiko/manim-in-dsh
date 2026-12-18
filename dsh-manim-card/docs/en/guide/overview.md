# What It Is

dsh-manim-card adds one animation card to DeepSeek Harness: the AI writes standard Manim (Python) code in a session, and a playable, code-inspectable, video-exportable card appears right in the chat stream. The code runs in the browser, so rendering requires no local Python; video export comes in two forms — a locally installed Manim (that row stays disabled when the environment is incomplete) and frame-by-frame export in the browser (available to everyone, no real-time playback).

| Where it lands | What |
| --- | --- |
| Chat stream | Animation cards: manual play, code viewing, video export (native render / Web export, each with quality tiers) |
| A tool | `manim_card`: the AI submits Manim Python, which is prechecked before the call returns |
| Plugin detail page | The configuration section: browser runtime status, local environment probes and the local library list |

The rendering engine and the Python runtime come from the core package [manim-live](https://snowowowo.github.io/manim-live/) and are installed together with this plugin; nothing else needs configuring.
