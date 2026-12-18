# Known Issues

This page lists problems reproduced on a real machine that the current version has not solved yet. Each entry gives the trigger, the symptom, the cause, and the workaround.

## Local export fails with `'Dot' object is not callable` (open)

Web export and local rendering are not the same implementation: the first runs manim-web in the browser, the second calls the Manim CLI installed on the machine to render an mp4. `TracedPath` exists in both, but its first parameter means the opposite thing, so a single line cannot satisfy both.

### Trigger

Passing a mobject as the first positional argument of `TracedPath`:

```python
pen = Dot(radius=0.001)
wave = TracedPath(pen, stroke_color=YELLOW, stroke_width=4)
```

### Symptom

Web export produces the video normally; local export raises `TypeError: 'Dot' object is not callable` while the scene updates, with the stack pointing at `TracedPath.update_path` — the traced point is being called as a function.

### Cause

| Runtime | Constructor | Mobject passed | Method passed (`pen.get_center`) |
| --- | --- | --- | --- |
| Manim CE 0.22.0 (local CLI) | `TracedPath(traced_point_func: Callable, ...)` | `update_path` calls `self.traced_point_func()`, raising `TypeError` | Works |
| manim-web (browser) | `TracedPath(trackedMobject: Mobject, options?)` | Works; reads `trackedMobject.getCenter()` while constructing | Raises `getCenter is not a function` while constructing |

Each spelling works on exactly one side, so no single version of the code serves both export paths.

### Workaround

Decide which export path the animation takes first, then write to that path's contract.

| Export path | Spelling |
| --- | --- |
| Web export | `TracedPath(pen)` |
| Local rendering | `TracedPath(pen.get_center)` |

If both paths are needed, the code has to dispatch by runtime; the plugin does not offer such dispatch today.

Note also that the plugin's precheck runs inside the browser runtime, so it only verifies that the code works on manim-web. Problems that fail on the local Manim alone do not surface during precheck — the card renders as usual and only fails at export time.

### Status

Open. A feasible direction is for the core package to adapt `TracedPath` inside the browser runtime: when it receives a callable, hold an internal mobject and drive it with the call's return value, so the standard Manim spelling works in the browser too. The cost and boundaries of that adaptation have not been assessed.
