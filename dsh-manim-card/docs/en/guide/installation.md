# Installation

## Prerequisites

DeepSeek Harness desktop. The runtime assets (Python runtime and formula fonts) ship with the plugin, so rendering requires no local Python or other dependency. The one thing that may use your machine is the **native-render path of video export**: it uses a locally installed `manim` and `ffmpeg` (that row stays disabled without them; rendering is unaffected, and so is the browser-export fallback). See the [configuration section](/en/guide/config#local-environment) for the per-item probes.

## Install

This plugin is distributed in the `dsh-manim-card/` subdirectory of this repository (a fork of [snowowowo/dsh-manim-card](https://github.com/snowowowo/dsh-manim-card)). Pack it in the plugin directory first, then install that tarball from the host's plugin manager; with the CLI, name the profile (e.g. `web`):

```bash
cd dsh-manim-card
pnpm pack
dsh plugin --profile web add ./dsh-manim-card-<version>.tgz
```

After installing, refresh the host page: Manim Card appears on the Plugins page, and the section below the package name and description on its detail page is this plugin's configuration.

## Network

The first render fetches the runtime assets into the browser (about 13 MB); afterwards everything works offline. When the code uses a third-party library that is not bundled (such as `import pandas`), it is fetched over the network once and then cached locally.

## Uninstall

Uninstall through the host's plugin management. The cache directory `~/.dsh/cache/manim-live/pyodide/` lives outside the plugin directory and is not removed; delete it by hand to reclaim the space.
