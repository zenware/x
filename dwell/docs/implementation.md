# dwell: implementation

## 1. UI stack: GPUI

GTK4 was the boring default: `GtkTextView` gives editing, selection, undo, IME,
and accessibility for free, and `gtk4-layer-shell` gives exclusive keyboard
focus. The cost is a non-GPU toolkit with ~150 ms cold start (mitigated by a
resident daemon) and a look that has nothing to do with the rest of the desktop.

GPUI is viable now, which was not true when the first draft of this design was
written. Verified against the published crates (not blog posts):

| Requirement | GPUI support |
| --- | --- |
| `wlr-layer-shell` | `WindowKind::LayerShell(LayerShellOptions { .. })` |
| Exclusive keyboard focus | `KeyboardInteractivity::Exclusive` |
| Transparent, borderless pad | `WindowBackgroundAppearance::Transparent`, `titlebar: None` |
| Anchoring and margins | `Anchor`, `margin: (top, right, bottom, left)` |
| Identity for compositor rules | `WindowOptions::app_id` |
| Multiline editing widget | `gpui-component` `Textarea` (third-party, pinned) |

The API is real: `gpui-pre` 0.3.12 ships `src/platform/layer_shell.rs` and
`examples/layer_shell.rs`. So the pad can be GPU-rendered, instant, and visually
consistent with a Zed-style desktop.

### 1.1 Dependency reality

The official crates.io `gpui` is stale (0.2.2) and predates the layer-shell
work; do not use it. Two maintained paths exist:

| Path | Crates | Notes |
| --- | --- | --- |
| **Pinned snapshot (recommended)** | `gpui-pre` 0.3.12, `gpui-pre-platform` 0.3.12, `gpui-component` 0.9.1, `gpui-base` 0.9.1 | Published, exact-versioned; `gpui-pre` is a snapshot of `zed@d2a4fb6`; layer-shell verified. `gpui-component` depends on exactly these versions. |
| Community fork | `gpui-ce` 0.3.0, `gpui-ce-platform` 0.3.0 | Same shape, independently versioned; use if the snapshot stack stalls. |
| Zed `main` git rev | `gpui`, `gpui_platform` workspace crates | Newest fixes, no versions at all. Only if a snapshot is missing something. |

`gpui-pre` and `gpui-pre-platform` rename the package but keep the library names
`gpui` and `gpui_platform`, so code looks exactly like upstream examples:

```toml
[dependencies]
gpui = { package = "gpui-pre", version = "=0.3.12" }
gpui_platform = { package = "gpui-pre-platform", version = "=0.3.12", features = ["wayland", "x11"] }
gpui-component = "=0.9.1"
harper-core = "3"

[profile.release]
lto = "thin"
```

Pin with `=` and commit `Cargo.lock`. `gpui-component` and `gpui-base` are from
a different maintainer (longbridge) than `gpui-pre`; treat the set as one
versioned unit and bump all four together.

Accessibility is the one place GPUI is weaker than GTK4. AccessKit support
exists but is young. This tool is keyboard-first and single-purpose, so that is
an acceptable trade for v1; note it in the README rather than pretending.

### 1.2 Keep the core UI-agnostic

`dwell-core` must not depend on gpui. It owns the store, slots, compositor
adapters, injection, and the harper worker. `dwell-ui` is a frontend over a
small boundary. If GPUI churn becomes a tax, a GTK4 frontend is roughly two days
of work against the same core, and that reversibility is worth the crate
boundary.

## 2. Crate layout

```
dwell/
  Cargo.toml              # workspace
  crates/
    dwell-core/           # no UI dependency
      src/store.rs        # SQLite, slots, retention
      src/compositor/     # niri.rs, sway.rs, mod.rs (trait)
      src/inject.rs       # wl-copy / wtype / ydotool
      src/harper.rs       # debounced lint worker
      src/slot.rs         # normalization rules
      src/ipc.rs          # JSON-line protocol types
    dwell-cli/            # `dwell` binary: daemon, toggle/release/list/open/purge
    dwell-ui/             # gpui layer-shell pad
  docs/
```

The daemon and the UI are one process: `dwell` with no arguments ensures the
daemon is running and forwards the command over the socket; `dwell daemon` runs
the event loop. A second `dwell` invocation is a client. Single binary, no
supervisor logic.

## 3. Layer-shell pad

Verified window options (shape taken from `gpui-pre`'s layer-shell example):

```rust
use gpui::{layer_shell::*, px, App, Bounds, Size, WindowBackgroundAppearance,
           WindowBounds, WindowKind, WindowOptions};

cx.open_window(
    WindowOptions {
        titlebar: None,
        app_id: Some("dwell".into()),
        window_background: WindowBackgroundAppearance::Transparent,
        window_bounds: Some(WindowBounds::Windowed(Bounds {
            origin: gpui::point(px(0.), px(0.)),
            size: Size::new(px(640.), px(220.)),
        })),
        kind: WindowKind::LayerShell(LayerShellOptions {
            namespace: "dwell".into(),
            layer: Layer::Overlay,
            anchor: Anchor::BOTTOM,
            exclusive_zone: None,          // never reserve screen space
            margin: Some((px(0.), px(0.), px(120.), px(0.))),
            keyboard_interactivity: KeyboardInteractivity::Exclusive,
        }),
        ..Default::default()
    },
    |_, cx| cx.new(Pad::new),
)?;
```

Two P0 unknowns, both cheap to settle:

1. **Horizontal placement.** With only `Anchor::BOTTOM`, position on the
   unanchored axis is compositor-defined. Deterministic alternative:
   read the focused output's logical width from `niri msg --json outputs`, set
   `Anchor::BOTTOM | Anchor::LEFT | Anchor::RIGHT`, and put
   `(output_width - pad_width) / 2` in the left/right margins.
2. **Exclusive focus semantics on niri.** Confirm that the pad receives keys
   immediately after `open_window`, that `Esc` reaches it, and that releasing
   the surface returns focus to the compositor's previous window.

Keep the window alive and hidden between uses (`Window::minimize` is wrong for
layer surfaces; unmap/remap or set `keyboard_interactivity` back to `None`).
Opening must be a map, not a process start. If GPUI cannot hide/reshow a layer
surface cleanly, create it on demand and accept ~30 ms; measure in P0.

## 4. Text editing and harper

### 4.1 Editing

Use `gpui-component`'s multiline `Textarea` for v1: selection, cursor motion,
IME, undo, and scrolling are the expensive parts, and they are not the point of
this project. Keep the editor behind a thin `PadModel` so it can be replaced.

If `Textarea` cannot render decorations at glyph granularity, two fallbacks in
order of preference:

1. Implement a custom element that lays out each line with
   `TextSystem::layout_line` (public: `text_system.rs`) and paints lint spans
   itself. This is the Zed-style approach and gives squiggles.
2. Tint the offending span's background (`--error` at low alpha) instead of
   underlining. Ugly, but a one-line change and shippable.

### 4.2 Harper

`harper-core` 3.x, linked in-process.

- Debounce 200 ms after the last keystroke; lint on a background thread; publish
  spans back to the UI thread.
- Map harper's **byte** spans to **char** offsets once, at the boundary. Chat
  text is full of emoji; byte/char confusion is the classic bug in this
  integration.
- Render `Lint` + first `Suggestion`. `Ctrl+.` jumps to the next lint,
  `Alt+Enter` applies the suggestion at the caret, `Ctrl+Shift+D` adds the word
  to the dictionary.
- Reuse `~/.config/harper-ls/dictionary.txt` so words learned in the editor
  apply here. Pass `ignore` through to the lint group.
- Escape hatch for a non-Rust UI: `harper-cli lint --format json` reads stdin
  when no input path is given. Not needed with GPUI, but it exists.

## 5. Compositor adapters

```rust
pub trait Compositor {
    fn focused_window(&self) -> Result<WindowInfo>;   // id, app_id, title, output
    fn focus_window(&self, id: u64) -> Result<()>;
    fn wait_focused(&self, id: u64, app_id: &str, timeout: Duration) -> Result<()>;
    fn windows(&self) -> Result<Vec<WindowInfo>>;
}
```

Selected by `$NIRI_SOCKET` / `$SWAYSOCK`; fail loudly if neither is present.

### 5.1 niri

Talk to `$NIRI_SOCKET` directly: one JSON request per line, one JSON reply per
line (`{"Ok": ...} | {"Err": ...}`). This avoids spawning a process per poll
during focus verification.

| Need | Command |
| --- | --- |
| Focused window | `niri msg --json focused-window` -> `{id, title, app_id, workspace_id, is_focused}` |
| Focus by id | `niri msg action focus-window --id 12` |
| Wait for focus | `niri msg --json event-stream`, watch `WindowFocusChanged` / `WindowClosed` |
| Output geometry | `niri msg --json outputs`, `niri msg --json focused-output` |

### 5.2 sway

| Need | Command |
| --- | --- |
| Focused window | `swaymsg -t get_tree` (find `focused: true`) |
| Focus by id | `swaymsg [con_id=12] focus` |
| Wait for focus | `swaymsg -t subscribe '["window"]'` |
| XWayland identity | `window_properties.class` instead of `app_id` |

### 5.3 Release sequence

```mermaid
sequenceDiagram
  participant U as User
  participant C as niri/sway
  participant D as dwell daemon
  participant DB as drafts.db
  participant T as Target

  U->>C: Mod+Shift+Return
  C->>D: dwell release
  D->>DB: persist body (state=active)
  D->>D: hide pad
  D->>C: focus-window --id 12
  C-->>D: WindowFocusChanged(12)
  D->>D: verify id + app_id within 400 ms
  alt verification fails
    D->>T: nothing
    D->>D: remap pad, show error, keep draft
  else verified
    D->>D: wl-copy --paste-once
    D->>C: wtype -M ctrl v -m ctrl
    C->>T: paste
    D->>DB: state=released; FIFO trim
  end
```

## 6. Injection

```sh
wl-copy --paste-once < body        # clipboard for fidelity
wtype -M ctrl v -m ctrl            # paste keystroke
```

Fallbacks: `wtype -t "$body"` (no clipboard, keysym-limited), `ydotool key
29:1 47:1 47:0 29:0` (uinput), or clipboard-only with a notification.

Rules from the design that live in code:

- Strip trailing whitespace/newlines before writing the clipboard.
- Never restore the previous clipboard content; `--paste-once` is the privacy
  story. A clipboard manager may still capture it; say so in the docs.
- Per-app override resolution happens before the clipboard write, so a failing
  `type` mode never touches the clipboard.

## 7. IPC

`$XDG_RUNTIME_DIR/dwell.sock`, one JSON object per line, one reply per line.

```json
{"cmd":"toggle"}
{"cmd":"release"}
{"cmd":"hide"}
{"cmd":"discard"}
{"cmd":"list"}
{"cmd":"open","id":42}
{"cmd":"status"}
{"ok":true,"pad_open":true,"slot":"discord\u001f#design","target":{"id":12,"app_id":"discord"},"lints":2}
```

`toggle`, `release`, `hide`, `discard` reply immediately; errors carry a `code`
(`target_gone`, `focus_timeout`, `app_mismatch`) so the pad can render the right
message.

## 8. Build plan

### P0: spike (1 day)

- Layer-shell pad with `KeyboardInteractivity::Exclusive` on niri.
- Snapshot the focused window, reopen the pad, restore focus, `wl-copy` +
  `wtype` into a real app.
- Resolve horizontal placement and hide/reshow behaviour.
- Record the working snippet in this file.

Acceptance: text lands in the focused input, in the right window, twice in a row,
including after a `toggle`/hide cycle. Nothing is injected if focus verification
is disabled and the target is wrong (proves the guard matters).

### P1: core (3-4 days)

- `dwell-core`: schema, slot normalization, retention with the FIFO query,
  IPC types, niri adapter, injection modes.
- `dwell-cli`: daemon lifecycle, `toggle`/`release`/`hide`/`discard`.
- Pad: `Textarea`, debounced persistence, header (slot + age), footer keys.

Acceptance: kill the daemon mid-edit; the draft returns within one debounce
interval. Close the target window; release aborts and the text survives.

### P2: harper (2 days)

- Worker-thread lint, span mapping, decoration rendering, jump/apply/dictionary.
- Measure worst-case lint latency on a 2 KB draft; keep it under one frame
  budget or move it further off the keystroke path.

### P3: history and picker (1-2 days)

- `dwell list` (fuzzy, ranked by recency, app filter), `open`, `archive`,
  `purge` with a dry-run listing.
- Ensure `open` copies into a new active draft; the historical row is untouched.

### P4: packaging (1 day)

- Flake + NixOS/home-manager modules, systemd user unit, runtime deps.
- CI: `cargo fmt`, `clippy -D warnings`, `cargo test` for core, headless sway
  end-to-end.

## 9. Test harness

The hard part is asserting that injection happened without reading a foreign
text field (which is impossible). Use a cooperative client:

- `test-client/`: a tiny GTK4 window with one entry that appends its buffer to
  `$XDG_RUNTIME_DIR/test-client.txt` on every change.
- Run it under headless sway (`WLR_BACKENDS=headless`, `WLR_RENDERER=pixman` for
  stability; llvmpipe for the GPUI pad if it insists on GPU).
- Drive: focus the entry, `dwell toggle`, type via the pad model (or IPC), then
  `dwell release`; assert the file contains the body.
- niri has no equivalent CI harness; keep a manual checklist in this doc:
  layer focus, placement on a second output, focus restore across workspaces,
  `wtype` layout after repeated open/close.

## 10. Nix

```nix
{ pkgs, ... }: {
  environment.systemPackages = [ pkgs.dwell ];
  hardware.graphics.enable = true;          # GPUI needs Vulkan/GL

  systemd.user.services.dwell = {
    wantedBy = [ "graphical-session.target" ];
    partOf   = [ "graphical-session.target" ];
    serviceConfig = {
      ExecStart = "${pkgs.dwell}/bin/dwell daemon";
      Restart = "on-failure";
      RestartSec = 1;
    };
  };
}
```

Runtime deps: `wl-clipboard`, `wtype` (`ydotool` optional), `harper` dictionary
defaults. Build deps: `pkg-config`, `libxkbcommon`, `wayland`, `vulkan-loader`,
`libGL`. Put the compositor binds in the user's niri/sway config; a home-manager
module can write the config TOML, not the compositor config.

Also add `dwell` to the `x` devenv only when there is code to build; the docs
land first.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| GPUI pre-1.0 API churn | Exact `=` pins, `Cargo.lock` committed, core stays UI-free |
| `gpui-pre` snapshot stops tracking upstream | Switch to `gpui-ce` or a Zed git rev; the pad is one crate |
| `Textarea` cannot paint glyph-level lint spans | Custom element over `TextSystem::layout_line`; tinted-background fallback |
| niri layer-surface hide/reshow quirks | P0 measures; worst case create/destroy per open |
| `wtype` keymap resets on niri | `ydotool` fallback behind config, documented |
| Clipboard managers capture drafts | Documented; `--paste-once` plus `exclude_apps` |
| Focus-restore race | Poll + `app_id` verification, abort by default |

## 12. Decisions

- `release` is the only injection trigger; `Enter` never releases.
- No TTL, no cap on active/archived drafts; FIFO only over released/discarded.
- Paste is the default injection mode; `type`/`ydotool` are opt-in.
- GPUI with pinned published crates; core is framework-agnostic so GTK4 remains
  a fallback, not a rewrite.
