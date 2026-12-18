---
layout: home

hero:
  name: dsh-manim-card
  text: Manim animations in chat
  tagline: "Say \"draw a unit circle with Manim\" and an animation card appears in the chat — play it, read the code, export the video. Rendering needs nothing installed on your machine."
  actions:
    - theme: brand
      text: Installation
      link: /en/guide/installation
    - theme: alt
      text: Usage in Chat
      link: /en/guide/usage
    - theme: alt
      text: GitHub
      link: https://github.com/snowowowo/dsh-manim-card
---

## What a card looks like

Say "draw a definite integral with Manim" in a session, and the card appears in the chat stream:

![A Manim animation card in the chat stream: a title line, a canvas, three buttons on the right](../shots/card-preview.png)

The top bar holds the title and three buttons — play, view code and export video (which opens a two-row menu: native render / Web export, each with a quality submenu). Once playback finishes the card rests on the final frame and never replays by itself.

## Install

1. Install the plugin into DeepSeek Harness desktop following [Installation](/en/guide/installation);
2. Refresh the host page;
3. Say "draw a unit circle with Manim" in a session.
