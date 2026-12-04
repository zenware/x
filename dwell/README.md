# dwell

A pre-send scratchpad for any text input on Wayland.

Focus the input you are about to type into, press `Mod+grave`, and dwell opens a
small floating pad over the window you came from. Edit in peace, let harper
check the grammar, then press `Mod+Shift+Return` to inject the text into the
field you started from. Nothing leaves the pad until you do that.

Status: design. No code yet.

## Why this exists

Chat inputs are a hostile editing surface: Enter sends, focus is fragile, a
refresh eats the draft, and the box is three lines tall. dwell separates
*composing* from *sending*:

- The pad never auto-sends. Enter inserts a newline; release is its own hotkey.
- Every keystroke is persisted (SQLite, debounced 200 ms), keyed by the window
  it came from, so a browser crash, refresh, or compositor restart loses nothing.
- Drafts are never expired. No TTL, no automatic deletion of unsent work. A
  draft can legitimately be finished two years later.
- Grammar checking is local (`harper-core`); no text leaves the machine.

## Non-goals

- Not a clipboard manager. Noctalia already ships clipboard history; dwell
  stores drafts, not copied text.
- Not an i3/sway "scratchpad" (the hidden-workspace dropdown). Different thing,
  unfortunate name collision, hence "dwell".
- Not cross-platform. Wayland-only by construction: the design depends on
  compositor IPC and `wlr-layer-shell`, neither of which exists on macOS.

## Stack

| Piece | Choice |
| --- | --- |
| UI | GPUI (`gpui-pre` snapshot) + `gpui-component` |
| Grammar | `harper-core` |
| Storage | SQLite (WAL) |
| Compositor | `niri msg` (primary), `swaymsg` (secondary) |
| Injection | `wl-clipboard` + `wtype` |

## Docs

- [Design](docs/design.md): behaviour, slots, retention, safety invariants,
  schema, config.
- [Implementation](docs/implementation.md): GPUI stack, crates, exact IPC
  commands, build plan.

## Planned layout

```
dwell/
  crates/
    dwell-core/   # slots, store, compositor adapters, injection, harper worker
    dwell-cli/    # `dwell` binary: daemon, IPC client, list/open/purge
    dwell-ui/     # GPUI layer-shell pad
  docs/
```
