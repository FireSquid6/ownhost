# Web console: Fleet reuse

Ownhost reuses Fleet’s server-side VT parsing and webterm cell encoding. The
source is [FireSquid6/fleet at `d2267afb4c245b6d882f515e53abd1b9c15601f5`](https://github.com/FireSquid6/fleet/tree/d2267afb4c245b6d882f515e53abd1b9c15601f5).
`packages/web/terminal-fleet/` contains byte-for-byte copies of
[`bun-vt/src` modules](https://github.com/FireSquid6/fleet/tree/d2267afb4c245b6d882f515e53abd1b9c15601f5/packages/bun-vt/src)
and [`webterm/encode.ts` and `protocol.ts`](https://github.com/FireSquid6/fleet/tree/d2267afb4c245b6d882f515e53abd1b9c15601f5/packages/webterm).
`types.d.ts` is Ownhost’s type-only shim for the encoder’s workspace import.

## Packaging and license

- Fleet’s [bun-vt manifest](https://github.com/FireSquid6/fleet/blob/d2267afb4c245b6d882f515e53abd1b9c15601f5/packages/bun-vt/package.json)
  and [webterm manifest](https://github.com/FireSquid6/fleet/blob/d2267afb4c245b6d882f515e53abd1b9c15601f5/packages/webterm/package.json)
  mark both as private; `webterm` resolves `bun-vt` via `workspace:*`.
  The public npm `webterm` is [a different project](https://registry.npmjs.org/webterm/1.0.2);
  public npm has no `bun-vt` package under that name. A Fleet root Git install
  is not a standalone install of the two packages. Pinning the vendored source
  avoids an install-time Fleet checkout, workspace rewriting, and new dependencies.
- FireSquid6's Fleet code included in Ownhost is distributed under the [Ownhost MIT license](../LICENSE). This applies to the included files, not the rest of the Fleet tree. [Fleet identifies bun-vt as a TypeScript libghostty port](https://github.com/FireSquid6/fleet/blob/d2267afb4c245b6d882f515e53abd1b9c15601f5/packages/bun-vt/README.md); the license includes the [Ghostty MIT notice](https://github.com/ghostty-org/ghostty/blob/main/LICENSE).

## Behavior and limits

The browser requests `console.logs` with `{ id, render: 'webterm' }`; callers
omitting `render` continue to receive raw strings. The runtime uses Fleet’s
VT parser and SGR interpreter to generate compact webterm-style runs. It does not
use Fleet’s PTY bridge, alternate screen, cursor movement or input frames. Only
SGR styling is interpreted; escape sequences cannot set browser titles, make
links or execute commands. Blink and invisible attributes do not hide output.
React renders the resulting text as text, not HTML. A new line resets style;
graphemes remain intact and wrap at each viewer’s width without resizing Minecraft.

Fleet has bounded, non-reflowing scrollback, but the upstream webterm grid
encoder sends only the visible grid. Ownhost instead replays recent **source
lines** from the runtime. Browser snapshots are capped at 500 lines and 256 Ki
UTF-16 code units, with individual lines clipped at 16 Ki code units. Older lines
may fall out before a viewer sees them under heavy output; use CLI follow or
historical log files when a recent snapshot is insufficient.

The log stream is a refresh notification for the browser. One replay request per
viewer can be in flight; bursts are coalesced and reconnect refreshes the current
snapshot. Closing the component only unsubscribes the viewer. The separate command
field holds drafts per server for the lifetime of the console component. It sends
one `console.send` request; success acknowledges delivery to Minecraft stdin, not
execution or a response. There is no shell or PTY in this path.

Verify the renderer and replay scheduling with `bun test packages/web/terminal-*.test.ts`.
The browser fixture was also exercised in isolated Chromium at 320px and 1180px:
ANSI/Unicode, literal markup, server-scoped drafts, exact command delivery,
rejection, reconnect refresh and unsubscribe. This does not replace M09’s
end-to-end checks with the runtime, CLI and concurrent viewers.
