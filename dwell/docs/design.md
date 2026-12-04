# dwell: design

## 1. Terms

| Term | Meaning |
| --- | --- |
| **pad** | The floating layer-shell window you edit in. |
| **target** | The window that was keyboard-focused when the pad opened. |
| **slot** | Identity of a draft: `app_id` + normalized window title. Per window, not per input field. |
| **release** | The explicit action that injects the pad body into the target. Never automatic. |
| **active draft** | At most one per slot; the thing `toggle` reopens. |

## 2. Platform constraints

These are not implementation details to work around; they are the substrate the
product is shaped by.

### 2.1 There is no way to read or write a foreign text field

Wayland has no protocol that lets process A read or modify the text field of
process B. `zwp_text_input_v3` gives an *input method* partial access, but only
for clients that implement it, and sway's support is incomplete to the point
that Chromium's implementation does not work there
([sway#8276](https://github.com/swaywm/sway/issues/8276), open). So:

- The pad starts empty; it cannot import the target's existing text.
- Release is a paste (or synthesized keystrokes), not a `set_text` call.
- The pad is keyed per *window*, because field identity does not exist.

If the user has a selection in the target, `wl-paste --primary` can seed the pad
as an explicit "import selection" command. That is the only possible import.

### 2.2 There are no global hotkeys

Wayland has no portable global key grab. Every hotkey is a compositor binding
that runs a command. dwell therefore ships as a resident daemon plus a CLI that
the binding invokes:

```conf
# sway
bindsym $mod+grave exec dwell toggle
bindsym $mod+Shift+Return exec dwell release
```

```kdl
// niri
Mod+grave { spawn "dwell" "toggle"; }
Mod+Shift+Return { spawn "dwell" "release"; }
```

### 2.3 Focus is the only routing mechanism

Injection has to go wherever the keyboard focus currently is. Opening the pad
takes focus away from the target, so release must:

1. remember the target at open time (compositor IPC),
2. hide the pad,
3. restore focus to the target,
4. verify the target really is focused,
5. only then paste or type.

Skipping step 4 is how a tool like this pastes your private draft into the wrong
window. It is non-negotiable.

### 2.4 Compositor IPC is the only source of window identity

`app_id`, title, id, and geometry come from the compositor. Both supported
compositors expose JSON:

- niri: `niri msg --json focused-window`, direct JSON requests over
  `$NIRI_SOCKET`.
- sway: `swaymsg -t get_tree`, `swaymsg -t subscribe '["window"]'`.

## 3. Compositor reality

Niri and sway are both Wayland compositors; you run one, not Niri-on-sway. Niri
is the primary target (scrollable tiling), sway is the secondary target and the
CI harness.

Noctalia v5 is a native C++/OpenGL ES shell layered on top of a compositor, not
a widget framework and not Quickshell anymore (that was v4). dwell is a
standalone process; do not integrate it into Noctalia's renderer. It should
cooperate with Noctalia's clipboard history, not replace it.

## 4. Lifecycle

### 4.1 Actions

| Action | Binding | Behaviour |
| --- | --- | --- |
| `toggle` | `Mod+grave` | Open the pad for the focused window's slot, or hide it if already open. |
| `release` | `Mod+Shift+Return` | Hide, restore focus, verify target, inject, mark released. |
| `hide` | `Esc` (in pad) | Hide the pad; draft stays active. |
| `discard` | `Mod+Shift+Backspace` | Hide and mark discarded after confirmation. |
| `list` | `dwell list` | Fuzzy picker over all drafts and history. |
| `open` | `dwell open <id>` | Seed a new active draft from a stored one. |
| `purge` | `dwell purge` | Explicit deletion, always shows what it will remove first. |

`Enter` inside the pad always inserts a newline. `Ctrl+Enter` is a local alias
for `release`; it goes through exactly the same code path as the compositor
binding.

### 4.2 Draft states

```mermaid
stateDiagram-v2
    [*] --> active: first keystroke in a slot
    active --> released: release, target verified
    active --> discarded: explicit discard
    active --> archived: explicit archive
    released --> active: reopen (body copied into a new active draft)
    discarded --> active: reopen (body copied into a new active draft)
    released --> [*]: FIFO eviction past history limit
    discarded --> [*]: FIFO eviction past history limit
    archived --> [*]: never automatic; explicit purge only
```

`released` and `discarded` are the history ring. `archived` is the escape hatch
that keeps a draft forever and hides it from the default picker. `active` drafts
are never evicted.

## 5. Slots

A slot is `app_id + "\x1f" + normalize(title)`.

- `app_id` separates a web chat in Firefox from the native client with the same
  title.
- `normalize` strips volatile prefixes and suffixes via configurable regexes:
  `(3) ` unread counts, ` - Mozilla Firefox`, trailing `*`.
- If the normalized title is empty, the slot collapses to `app_id` alone, which
  means one draft per app. Acceptable; still never deleted.

Examples:

| Window | Slot |
| --- | --- |
| `(3) #design - Workspace - Slack` | `slack` / `#design - Workspace` |
| `#general | Discord` | `discord` / `#general | Discord` |
| `Alice - Element` | `element` / `Alice - Element` |
| `Inbox - Fastmail - Firefox` | `firefox` / `Inbox - Fastmail` |

Matching on reopen is exact-slot first, then `app_id` + fuzzy title. That fuzzy
fallback is what makes "two years later" work after a title drift.

## 6. Retention: no expiry, no cap on unsent work

The rule: **a draft leaves the database only when the user explicitly says so.**
Everything else is bounded bookkeeping.

### 6.1 The FIFO ring

`history` (default 100, minimum 1) applies to `released` and `discarded` rows
only. On each transition into one of those states, the oldest rows beyond the
limit are deleted in the same transaction.

- `history = 0` is refused at config parse time: dwell is the wrong tool for
  someone who does not want drafts kept.
- Config type is a non-zero integer, so 0 cannot be represented.

### 6.2 Active drafts are unbounded

There is no cap and no TTL on `active` or `archived` drafts.

The earlier worry ("what if someone has 500 apps?") was the wrong framing. One
active draft per slot means the count is bounded by the number of distinct
*windows/titles* someone has typed into, which is dozens, not hundreds. Slot
drift (a page title that changes per navigation) is the only real growth path,
and the answer to that is normalization and search, not deletion.

Storage is not a constraint: a 2 KB draft is a big draft. Ten thousand of them
is roughly 20 MB. The pressure is on the *picker*, and pickers are solved with
ranking and fuzzy search.

### 6.3 Why no TTL

A TTL silently deletes unsent work. That is the one failure dwell must never
have. Someone who leaves a draft for two years and comes back to finish it is a
success case, not a leak. If space ever matters, the user runs `dwell purge`,
which lists every draft it will delete and requires confirmation; a
`--older-than` flag exists for that explicit path only.

### 6.4 Recovery walkthrough

Two years later, same machine:

1. `dwell list` shows every draft, newest first, with app, title, age, snippet.
2. Pick the draft, `dwell open <id>` loads it into the pad (the historical row
   stays untouched; a new active draft is created).
3. Focus the input, click it, `dwell release`.

`dwell toggle` alone only restores a draft when the slot key still resolves; the
picker is the guaranteed path.

## 7. Release and injection

| `inject` | Mechanism | Use when |
| --- | --- | --- |
| `paste` (default) | `wl-copy --paste-once` then `wtype -M ctrl v -m ctrl` | correct for emoji, CJK, multiline |
| `type` | `wtype -t "<text>"` | target ignores Ctrl+V |
| `ydotool` | uinput keycodes | compositor lacks virtual-keyboard support |
| `clipboard` | `wl-copy` only, notify "paste manually" | maximum paranoia |

Per-app overrides by `app_id` glob.

Details that matter:

- Trailing whitespace/newlines are stripped by default (`release_newlines =
  "strip"`). Pasting `cmd\n` into something that interprets newline must not be
  possible by accident.
- `--paste-once` means the clipboard clears after the paste. A clipboard
  manager may still capture the text; that is documented, not fought.
- `wtype` on niri has had keymap/layout-group regressions around virtual
  keyboard teardown (niri#2314, closed; niri#3568, fixed). P0 tests this
  explicitly, with `ydotool` as fallback.

## 8. Safety invariants

1. Nothing reaches the target until `release`.
2. `Enter` in the pad inserts a newline; it never releases.
3. Release requires a re-verified target: after `focus-window --id N`, poll
   until the focused window is `N` *and* its `app_id` equals the snapshot, or
   abort within `focus_timeout_ms` (default 400).
4. Empty or whitespace-only bodies are a no-op.
5. The pad unmaps before injection. On failure it remaps with the text and an
   error; nothing is injected.
6. The body is persisted before the pad unmaps, so a crash mid-injection cannot
   lose it.
7. Never inject when the focused window is the pad, and never when `app_id`
   changed.

## 9. Failure modes

| Event | Behaviour |
| --- | --- |
| Target closed before release | Abort, keep draft, remap pad, notify "target gone". |
| Focus restore timeout / wrong `app_id` | Abort before any paste; same recovery. |
| Target ignores Ctrl+V | Optional auto-fallback to `type`; else leave text in clipboard and notify. |
| Daemon crash | At most one debounce interval lost (WAL, `synchronous=NORMAL`). |
| Compositor restart | Drafts unaffected; slots still match on reopen. |
| Double `toggle` | Single instance; second focuses the existing pad. |
| App resets caret on focus loss | Unavoidable. Paste lands in the newly focused field. Rare on GTK/Qt/Chromium. |
| Same title in two windows of one app | They share a slot. Accepted limitation of per-window keying. |

## 10. Storage

SQLite at `~/.local/share/dwell/drafts.db`, WAL, foreign keys off.

```sql
CREATE TABLE drafts (
  id          INTEGER PRIMARY KEY,
  slot        TEXT NOT NULL,
  app_id      TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  state       TEXT NOT NULL CHECK (state IN ('active','released','discarded','archived')),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  released_at INTEGER
);

CREATE UNIQUE INDEX drafts_one_active ON drafts(slot) WHERE state = 'active';
CREATE INDEX drafts_recent ON drafts(updated_at DESC) WHERE state <> 'active';
```

Eviction, same transaction as the state change:

```sql
DELETE FROM drafts
WHERE state IN ('released','discarded')
  AND id NOT IN (
    SELECT id FROM drafts
    WHERE state IN ('released','discarded')
    ORDER BY updated_at DESC
    LIMIT ?1
  )
  AND id <> ?2;  -- never the row currently open in the pad
```

Writes are debounced 200 ms after the last keystroke, plus an unconditional
write on hide/release/discard.

## 11. Config

`~/.config/dwell/config.toml`:

```toml
[retention]
history = 100            # released + discarded only; 0 is refused
# no ttl by design

[ui]
inject = "paste"         # paste | type | ydotool | clipboard
release_newlines = "strip"
focus_timeout_ms = 400
debounce_ms = 200
exclude_apps = ["keepassxc", "org.keepassxc.KeePassXC"]

[harper]
enabled = true
dialect = "american"     # american | british | canadian | australian
dictionary = "~/.config/harper-ls/dictionary.txt"
ignore = []              # harper rule names

[[slot_rules]]
app_id = "discord"
title_strip = '^\(\d+\)\s*'

[[slot_rules]]
app_id = "slack"
title_strip = '^\(\d+\)\s*'
```

## 12. Privacy

Drafts are often the most sensitive text on the machine.

- `0700` data dir, `0600` database.
- `exclude_apps` skips the pad entirely for password managers.
- No body text in journald, notifications, or error messages. Log slot ids and
  lengths only.
- `dwell purge` deletes rows and runs `VACUUM`. The docs say plainly that secure
  erase is not achievable on SSD/CoW filesystems.
- Optional encryption at rest (`age`) is a later feature; document it as
  whole-file encryption with the daemon holding the key while running.

## 13. Open questions

- GPUI layer-shell behaviour on niri (keyboard interactivity, margins) - P0.
- Slot normalization defaults for Discord, Slack, Element, and browsers.
- Multi-output placement: compute side margins from the focused output width, or
  accept a full-width bar on very small screens.
- Whether `dwell open <id>` should rewrite the existing row into `active` (loses
  history) or copy it (chosen: copy).
