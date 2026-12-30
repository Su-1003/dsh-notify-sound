<div align="center">

<img src="docs/icon.png" width="120" alt="dsh-notify-sound">

<h1>dsh-notify-sound</h1>

<a href="README.en.md">English</a>&nbsp;|&nbsp;<a href="README.md">简体中文</a>

<p>
  <img alt="license" src="https://img.shields.io/github/license/Su-1003/dsh-notify-sound?style=flat-square">
  <img alt="dependencies zero" src="https://img.shields.io/badge/dependencies-zero-brightgreen?style=flat-square">
  <img alt="build step none" src="https://img.shields.io/badge/build%20step-none-lightgrey?style=flat-square">
  <img alt="platform web" src="https://img.shields.io/badge/platform-web-blue?style=flat-square">
</p>

<p><i>A turn finished, the agent is waiting for your approval, or a run broke halfway — play a chime and drop a toast in the corner.<br>You no longer have to stare at the screen to know it is worth coming back.</i></p>

</div>

---

## What it does

| Kind | Trigger | Accent colour |
|---|---|---|
| **Turn finished** | session goes from `running` back to idle with nothing pending | green `#2ea043` |
| **Waiting for confirmation** | a `pendingInteraction` appears (approval / confirm dialog) | amber `#d29922` |
| **Failed / interrupted** | the turn ends but carries an error flag | red `#f85149` |

The sound only serves to call you once: all three kinds share **the same call shape** (a two-note chime); they differ only in the toast text and colour. To give each kind its own sound, split the `sameTone(f)` of a preset in `lib/client.cjs` into `{ done: [...], confirm: [...], error: [...] }`.

The toast copy is Chinese — `任务完成` / `需要你确认` / `出错 / 被中断` — and the settings panel is Chinese too; the plugin ships no translation layer. Everything below quotes those strings as-is so you know what to look for on screen.

<div align="center">

<img src="docs/toast-confirm.png" width="280" alt="Toast when the agent waits for approval">&nbsp;&nbsp;<img src="docs/toast-done.png" width="320" alt="Toast when a turn finishes">

</div>

## Features

- **No audio assets at all** — the chime is synthesised live with the Web Audio API (oscillator + exponential envelope). Zero resource files, zero runtime dependencies.
- **Twelve tones**: wood (default) / clean / soft / bell / alarm (triple) / minimal (single) / rising triad / marimba / water drop / falling pair / low thud / tick — every one is auditionable in the settings page.
- **Settings page**: **Settings → Notification sound** lets you mute the chime, turn the toasts off, adjust the volume (0%–150%), fire a test notification and reset to defaults.
- **No spam**: the same kind chimes at most once per 1.5 s; repeats within 4 s are coalesced into `×N` on the toast.
- **Toasts**: up to 4 at a time, auto-dismiss after 20 s, closable one by one or all at once.
- **Scoped to the DSH window**: the toast is a DOM element inside the page — no system notifications, nothing drawn over other apps; the container is `pointer-events:none`, so only the card itself takes clicks.
- **Never drifts into the sidebar**: if any ancestor of the mount point has `transform` / `filter`, `position:fixed` stops being viewport-relative, so the plugin measures and compensates every frame and keeps the overlay in the **viewport** corner.
- **First observation is only a baseline**: loading the plugin never floods you with history.

## Install

> Requires the DSH web GUI (the plugin declares `"platform": "web"`; the TUI is not supported).

**Option 1 — one command**

```bash
dsh plugin --profile web add github:Su-1003/dsh-notify-sound
```

Desktop profiles are usually named `desktop`; replace the `--profile` value with yours.

**Option 2 — drop it in manually**

```powershell
git clone https://github.com/Su-1003/dsh-notify-sound.git "$env:USERPROFILE\.dsh\plugins\dsh-notify-sound"
```

Then pick that directory under **Settings → Plugins → Local development** in the GUI. Once installed it shows up as this card:

![dsh-notify-sound in plugin settings](docs/plugin-card.png)

Restart DSH or reload the web GUI afterwards.

**First run**: browsers only allow audio after a user gesture, so click or press a key anywhere in the GUI once — the plugin unlocks its `AudioContext` then, and the chime works from that point on.

## Settings

Once installed, open **Settings → 通知提示音** (Notification sound):

<div align="center">

<img src="docs/settings.png" width="360" alt="Settings page: notification sound">

<sub>The panel itself is Chinese-only, so the labels below are quoted as they appear on screen. The screenshot predates the volume row. Twelve tone rows in total; the screenshot shows the first eight.</sub>

</div>

| Item | What it does |
|---|---|
| **提示音** (chime) switch | Off = toasts only, no sound |
| **通知条** (toasts) switch | Off = sound only, no toasts (the chime is still controlled by the **提示音** switch) |
| **音量** (volume) | − / slider / ＋, 0%–150% (default 100%); releasing previews the tone; disabled while the chime is off |
| **音色** (tone) list | twelve presets; click a row to select it, hit **试听** (preview) to hear it right away |
| **发送测试通知** (send test notification) | drops a real sample toast so you can check both the sound and the card |
| **恢复默认** (reset to defaults) | back to wood with both switches on and volume at 100% |

Preferences live in browser `localStorage` (`dsh-notify-sound.style` / `.sound` / `.banner` / `.volume`) and apply instantly; nothing is written to the host settings document. The console works too:

```javascript
localStorage.setItem("dsh-notify-sound.style", "bell");  // tone
localStorage.setItem("dsh-notify-sound.sound", "off");   // chime off
localStorage.setItem("dsh-notify-sound.banner", "off");  // toasts off
localStorage.setItem("dsh-notify-sound.volume", "100");  // volume, 0–150
```

## Known limitations

- **Web GUI only.** The host half is a stub (`lib/index.js`); everything happens in the browser half, `lib/client.cjs`.
- **Silent if the page has never been clicked** (browser AudioContext gesture policy). Toasts are unaffected.
- **Background tabs** get their timers throttled by the browser, so the chime can be delayed; whether it actually wakes you also depends on system notifications and tab policies.
- **A failed turn in the session you are looking at may be reported as "Turn finished"**: DSH marks that turn as read while the session is visible and focused, so the plugin never sees the failure flag (`completionFailed` is only true for unread completions); the error notice only fires once you leave that session.
- All three kinds share one call shape — intentional, not a bug.

## Layout

```
cordis.patch.yml   inserts the plugin row into the profile roster
lib/index.js       host half: a stub that only exposes a mountable apply
lib/client.cjs     browser half: state tracking + chime synthesis + toast overlay + settings page (prebuilt, no build step)
test/notify-sound.test.cjs  offline regression tests (npm test, zero dependencies, Node built-in test runner)
```

The decision logic comes from session-status transitions in the DSH client: a `pendingInteraction` appearing means confirmation is needed; `running` going from true to false with nothing pending means finished or failed. Since DSH 0.4.0 the associated service key is colon-style `uiSession:sessionStatus` (0.4.0-alpha.1 guide; the compatibility layer still accepts the old dot key), DSH 0.3.x exposes it as the separate dot service `uiSession.sessionStatus`, and older versions expose it on the `uiSession` service; the plugin supports all three (colon first, dot fallback). Activation only injects `sessions` and `slots`, and polls for up to 15 s waiting for the service to become ready.

## License

[MIT](LICENSE)
