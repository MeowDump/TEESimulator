// Owns the System screen: the read-only daemon/harvest status poll AND the canary
// updater. Nothing here reaches the shell except through the daemon seam
// (data/status.js and data/keyadmin.js). It degrades gracefully — an unreachable
// daemon yields a well-formed "unreachable" health snapshot and simply no update
// badge, never a thrown error.
//
// create(mount, { onHealth, onBadge })
//   onHealth(status)  report the latest health snapshot up to the top-bar pill
//   onBadge(bool)     report whether a canary update is available, for the nav dot
// Exposes { load, boot }: load() is called when the screen is shown; boot() runs
// the one-shot probes at startup so the pill and badge are seeded before the user
// ever opens this screen.

import { getStatus } from "../data/status.js";
import { keyAdmin } from "../data/keyadmin.js";
import * as overridesIo from "../data/overrides-io.js";
import { renderSystem, renderUpdatePanel, refreshHealth as patchHealthCards } from "../ui/system-view.js";
import { toast, confirmDialog } from "../ui/dom.js";
import { setFullScreen } from "../bridge/ksu.js";

const POLL_MS = 5000;
// How long to wait after writing overrides.json before re-reading status: the daemon's DATA_DIR watcher
// re-merges and re-pushes, then /status reflects the new override layer. The 5 s poll is the backstop.
const OVERRIDE_SETTLE_MS = 600;

const FULLSCREEN_STORAGE_KEY = "teesim-fullscreen";

function readFullScreenPreference() {
  try { return localStorage.getItem(FULLSCREEN_STORAGE_KEY) === "true"; }
  catch { return false; }
}

function saveFullScreenPreference(enabled) {
  try { localStorage.setItem(FULLSCREEN_STORAGE_KEY, enabled ? "true" : "false"); }
  catch (error) { console.warn("[settings] Could not persist full-screen preference:", error); }
}

function applyFullScreenPreference() {
  const enabled = readFullScreenPreference();
  const applied = setFullScreen(enabled);
  if (!applied && enabled) console.warn("[settings] Full-screen preference is saved, but this manager does not expose ksu.fullScreen().");
}

export function create(mount, opts = {}) {
  const updateMount = opts.updateMount || null;
  const slots = opts.slots || {};

  let status = null;
  let keyboxSummary = null;
  let fullScreen = readFullScreenPreference();
  applyFullScreenPreference();
  let update = null;      // canary probe result, or null when unreachable/unprobed
  let probed = false;     // has the canary probe resolved at least once?
  let canarySig = null;   // serialized `update` at last paint, to skip no-op re-renders
  let variant = "release";
  let installing = false;
  let installError = null;
  let notesOpen = false;

  let timer = null;
  let inFlight = false;
  let canaryInFlight = false;

  // What the Update card is a function of: the probe result AND whether it has
  // resolved yet (probed flips its "Checking…" vs "unavailable" copy). The periodic
  // health poll must not rebuild that card, so probeCanary re-renders only when this
  // signature changes.
  const canarySignature = () => JSON.stringify({ probed, update });

  function render() {
    renderSystem(mount, { status, fullScreen, keyboxSummary }, actions, slots);
    renderUpdatePanel(updateMount, { update, probed, variant, installing, installError, notesOpen }, actions);
    canarySig = canarySignature();
  }

  function withDeadline(promise, ms, fallback) {
    let timerId;
    return Promise.race([
      promise,
      new Promise((resolve) => { timerId = setTimeout(() => resolve(fallback), ms); }),
    ]).finally(() => clearTimeout(timerId));
  }

  // Health snapshot: never throws (getStatus returns an "unreachable" object), so
  // the pill always gets a truthful state. Patches ONLY the health + harvest cards so
  // the periodic 5 s poll never tears down the interactive Update card; if the screen
  // hasn't been fully painted yet (probed on boot), fall back to a full render.
  async function refreshHealth() {
    if (inFlight) return; // don't stack probes if one is slow
    inFlight = true;
    try {
      status = await withDeadline(getStatus(), 2600, {
        daemonRunning: false, reachable: false, hook: "unknown", api: "", hookActive: false,
        harvest: null, error: "Status check timed out",
      });
    } finally {
      inFlight = false;
    }
    if (!patchHealthCards(mount, status, actions, slots, keyboxSummary)) render();
  }

  // Persist one override edit to overrides.json, then let the daemon re-merge and re-push before we
  // re-read status. Writing an empty value (or reset) removes the key so the field falls back to the
  // daemon's computed default. Never throws to the view — surfaces failures as a toast.
  async function writeOverride(field, value) {
    const cur = await overridesIo.load();
    if (!cur.ok) { toast("Cannot read overrides.json: " + cur.error); return; }
    const next = { ...cur.overrides };
    if (value == null || value === "") delete next[field];
    else next[field] = value;
    const res = await overridesIo.save(next);
    if (!res.ok) { toast("Save failed: " + res.error); return; }
    toast("Fabricated value saved — applying…");
    await new Promise((r) => setTimeout(r, OVERRIDE_SETTLE_MS));
    await refreshHealth();
  }

  // Canary probe: sets the update state and the nav badge. A daemon that is down or
  // has no canary endpoint yet leaves update=null and clears the badge — silent.
  // Re-renders only when the probe result actually changed, so a repeat probe that
  // returns the same thing doesn't rebuild the Update card.
  async function probeCanary() {
    if (canaryInFlight || (probed && update)) return;
    canaryInFlight = true;
    let next = null;
    try {
      const res = await withDeadline(keyAdmin("canary"), 4200, null);
      next = res && res.ok !== false ? res : null;
    } catch {
      next = null;
    } finally {
      canaryInFlight = false;
    }
    update = next;
    probed = true;
    if (canarySignature() !== canarySig) render();
  }

  const actions = {
    onToggleFullScreen(enabled) {
      fullScreen = !!enabled;
      saveFullScreenPreference(fullScreen);
      const applied = setFullScreen(fullScreen);
      render();
      if (!applied && fullScreen) toast("Full-screen mode is not supported by this manager.");
    },

    // Harvest override edits (System screen "Overrides" group). Both write overrides.json and refresh.
    onSaveOverride(field, value) { writeOverride(field, value); },
    onResetOverride(field) { writeOverride(field, ""); },

    onSelectVariant(v) {
      if (v === variant) return;
      variant = v;
      render();
    },

    onToggleNotes() {
      notesOpen = !notesOpen;
      render();
    },

    async onInstall() {
      const latest = update && update.latest;
      if (!latest || !update.updateAvailable || installing) return;
      const label = "canary-" + (latest.code || "?") + " (" + variant + ")";
      if (!(await confirmDialog(`Install ${label}? This downloads and flashes the module over the current install.`, { confirmLabel: "Install", danger: false }))) return;

      installing = true;
      installError = null;
      render();
      try {
        const res = await keyAdmin("canaryInstall", { tag: latest.tag, variant });
        if (res && res.ok === false) {
          installError = res.message || "The daemon rejected the install.";
          toast("Install failed");
        } else {
          toast((res && res.message) || "Update flashed.");
        }
      } catch (e) {
        installError = e && e.message ? e.message : String(e);
        toast("Install failed: " + installError);
      } finally {
        installing = false;
        render();
      }
    },
  };

  // Poll health only while the screen is on-screen and the app is foreground, so a
  // hidden panel costs nothing. Canary is not polled — it's checked on boot/load.
  function visible() {
    return mount.offsetParent !== null && document.visibilityState === "visible";
  }
  function startPolling() {
    if (timer) return;
    timer = setInterval(() => { if (visible()) refreshHealth(); }, POLL_MS);
  }

  return {
    // One-shot probes at app startup: seed the pill and the badge without showing
    // this screen. Fire-and-forget; both degrade silently.
    boot() {
      render();
      refreshHealth();
      probeCanary();
    },

    refreshUpdateView() {
      renderUpdatePanel(updateMount, { update, probed, variant, installing, installError, notesOpen }, actions);
    },

    setKeyboxSummary(summary) {
      keyboxSummary = summary || null;
      if (!patchHealthCards(mount, status, actions, slots, keyboxSummary)) render();
    },

    load() {
      render();            // paint the last snapshot instantly
      startPolling();
      refreshHealth();
      probeCanary();
    },
  };
}
