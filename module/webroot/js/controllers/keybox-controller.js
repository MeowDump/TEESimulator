// Wires keybox-view to the keybox-io transport. The resting screen is the list;
// Import opens a bottom sheet whose transient state (the pending import's name +
// content) lives here. Nothing reaches the shell except via data/keybox-io.js, and
// every name it forwards is re-validated there before a path is built.

import { listKeyboxes, importKeybox, renameKeybox, deleteKeybox } from "../data/keybox-io.js";
import { keyAdmin } from "../data/keyadmin.js";
import { readRkpProps, setRkpProp, deleteRkpProp, restoreRkpProp } from "../data/rkp-io.js";
import { renderKeyboxes, renderKeyboxImport, renderKeyboxInspect, fillKeyboxInspect, keyboxesAreExpanded } from "../ui/keybox-view.js";
import { classifyKeyboxValidity } from "../domain/keybox-validity.js";
import { renderRkpSection } from "../ui/rkp-view.js";
import { el, toast, confirmDialog, promptDialog, openSheet, openOverlay } from "../ui/dom.js";
import { attachPullToRefresh } from "../ui/pull-refresh.js";

export function create(mount, opts = {}) {
  const rkpMount = opts.rkpMount || mount;
  let files = [];
  let validity = {};
  let validityLoading = false;
  let validityPromise = null;
  let validityRun = 0;
  let importName = "";      // the filename the pending import will be written as
  let importContent = "";   // the chosen file's text, read in the browser
  let error = null;
  let sheetHost = null;     // content element inside the import sheet
  let sheetOverlay = null;  // { close } while the sheet is open
  let inspectOverlay = null; // { close } while the inspect drill-in is open
  let rkpRows = [];         // the Remote Key Provision knobs this device defines (empty => no section)
  let rkpWrap = null;       // the <section> hosting that panel, recreated on every full render
  const onValidityUpdate = typeof opts.onValidityUpdate === "function" ? opts.onValidityUpdate : () => {};

  function publishValidity() {
    onValidityUpdate({ files: files.slice(), validity: { ...validity }, validityLoading });
  }

  function validityDetails(data) {
    const keys = Array.isArray(data && data.keys) ? data.keys : [];
    const certs = keys.flatMap((key) => Array.isArray(key.certs) ? key.certs : []);
    const result = classifyKeyboxValidity(data);
    const expiries = certs
      .filter((cert) => cert.notAfter != null && cert.notAfter !== "")
      .map((cert) => Number(cert.notAfter))
      .filter(Number.isFinite);
    const earliestExpiry = expiries.length ? Math.min(...expiries) : null;
    let expiry = "Unknown";
    if (earliestExpiry != null && Number.isFinite(new Date(earliestExpiry).getTime())) {
      expiry = new Date(earliestExpiry).toISOString().slice(0, 10);
    }
    const revoked = keys.some((key) => key.revoked) || certs.some((cert) => cert.revoked);
    const revocationVerified = data?.revocationListAvailable === true
      || (certs.length > 0 && certs.every((cert) => cert.revocationChecked === true));
    const revocationUnknown = !data || data.ok === false || data.revocationListAvailable === false
      || !revocationVerified
      || keys.some((key) => key.revocationChecked === false)
      || certs.some((cert) => cert.revocationChecked === false);
    const revocation = revoked ? "Revoked" : revocationUnknown ? "Unverified" : "Not revoked";
    return { ...result, expiry, revocation, certificates: certs.length };
  }

  function render() {
    renderKeyboxes(mount, { files, validity, validityLoading }, actions); // clears mount, paints the Keyboxes panel
    // RKP is mounted independently so the page can place it before Profiles.
    rkpWrap = rkpRows.length ? el("section", { class: "rkp-section" }) : null;
    if (rkpMount !== mount) rkpMount.replaceChildren();
    if (rkpWrap) { rkpMount.appendChild(rkpWrap); paintRkp(); }
  }

  function paintRkp() {
    if (rkpWrap) renderRkpSection(rkpWrap, { rows: rkpRows }, rkpActions);
  }

  async function refreshRkp() {
    rkpRows = await readRkpProps();
    // A toggle only ever changes a value (the knob stays present), so the wrapper is already there
    // and a repaint suffices; fall back to a full render only if the section has to appear/disappear.
    if (!!rkpRows.length === !!rkpWrap) paintRkp();
    else render();
  }

  function renderSheet() {
    if (!sheetHost) return;
    while (sheetHost.firstChild) sheetHost.removeChild(sheetHost.firstChild);
    sheetHost.appendChild(renderKeyboxImport({ importName, importContent, error }, actions));
  }

  async function loadValidity() {
    if (validityPromise || !files.length) return validityPromise;
    const run = ++validityRun;
    validityLoading = true;
    render();
    publishValidity();
    const names = files.filter((name) => !validity[name]);
    validityPromise = (async () => {
      let cursor = 0;
      const workers = Array.from({ length: Math.min(3, names.length) }, async () => {
        while (cursor < names.length) {
          const name = names[cursor++];
          try {
            const data = await keyAdmin("keyboxInspect", { name });
            if (run === validityRun) validity[name] = validityDetails(data);
          } catch (_) {
            if (run === validityRun) validity[name] = { status: "unknown", label: "Unverified", expiry: "Unknown", revocation: "Unverified", certificates: 0 };
          }
        }
      });
      await Promise.all(workers);
    })().finally(() => {
      if (run === validityRun) {
        validityLoading = false;
        validityPromise = null;
        render();
        publishValidity();
      }
    });
    return validityPromise;
  }

  async function refresh() {
    // Invalidate any scan against the previous file list; stale replies must not label renamed or
    // replaced keyboxes with results from their old contents.
    ++validityRun;
    validityPromise = null;
    validityLoading = false;
    files = await listKeyboxes();
    validity = {};
    rkpRows = await readRkpProps();
    render();
    publishValidity();
    // Run certificate checks in the background for the System Dashboard, even when the
    // detailed Keyboxes disclosure is still folded.
    void loadValidity();
  }

  function openImport() {
    importName = "";
    importContent = "";
    error = null;
    sheetHost = document.createElement("div");
    sheetHost.appendChild(renderKeyboxImport({ importName, importContent, error }, actions));
    sheetOverlay = openSheet(sheetHost, { label: "Import keybox", onClose: () => { sheetHost = null; sheetOverlay = null; } });
  }

  function closeImport() {
    if (sheetOverlay) sheetOverlay.close();
  }

  // Inspect drill-in: fetch the parsed keybox from the daemon (BouncyCastle does the
  // real X.509 work root-side) and pretty-print its chains. Read-only.
  async function openInspect(name) {
    let data;
    try {
      data = await keyAdmin("keyboxInspect", { name });
    } catch (e) {
      toast("Inspect failed: " + (e && e.message ? e.message : String(e)));
      return;
    }
    validity[name] = validityDetails(data);
    render();
    publishValidity();
    const content = renderKeyboxInspect({ name, data }, { close: () => closeInspect() });
    const body = content.querySelector(".drill-body");
    let detachPtr = null;
    inspectOverlay = openOverlay(content, {
      variant: "panel", label: "Keybox",
      onClose: () => { if (detachPtr) detachPtr(); detachPtr = null; inspectOverlay = null; },
    });
    // Pull down on the detail page to re-fetch Google's revocation list and re-verify in place.
    // The spinner must clear the overlay (z-index 40), and detachPtr removes the fixed dot on close.
    detachPtr = attachPullToRefresh(body, () => refreshInspect(name, body), { scroller: body, zIndex: 41 });
    const title = content.querySelector(".drill-title");
    if (title) title.focus();
  }

  // Re-inspect with a forced, cache-busted revocation-list refresh, then refill the same body node.
  async function refreshInspect(name, body) {
    let data;
    try {
      data = await keyAdmin("keyboxInspect", { name, refresh: true });
    } catch (e) {
      toast("Refresh failed: " + (e && e.message ? e.message : String(e)));
      return;
    }
    validity[name] = validityDetails(data);
    render();
    publishValidity();
    fillKeyboxInspect(body, { name, data });
  }

  function closeInspect() {
    if (inspectOverlay) inspectOverlay.close();
  }

  const actions = {
    onExpand() { return loadValidity(); },
    onImport() { openImport(); },
    inspect(name) { openInspect(name); },
    close() { closeImport(); },

    // Read the picked file entirely in the page (readAsText); no bytes touch the
    // shell here. Default the name to the file's basename unless one was typed.
    pickFile(file) {
      const reader = new FileReader();
      reader.onload = () => {
        importContent = reader.result == null ? "" : String(reader.result);
        if (!importName) importName = file.name || "";
        error = null;
        renderSheet();
      };
      reader.onerror = () => { error = "Could not read that file."; renderSheet(); };
      reader.readAsText(file);
    },

    // Keystrokes only update the field — no re-render, so the caret stays put.
    setImportName(v) {
      importName = v;
    },

    async import() {
      let r = await importKeybox(importName, importContent, files);
      if (!r.ok && r.exists) {
        if (!(await confirmDialog(`Overwrite existing keybox "${r.name}"?`))) return;
        r = await importKeybox(importName, importContent, files, true);
      }
      if (!r.ok) {
        error = r.error;
        toast("Import failed: " + (r.error || "unknown error"));
        renderSheet();
        return;
      }
      toast("Imported " + r.name);
      closeImport();
      return refresh();
    },

    async rename(name) {
      const next = await promptDialog(`Rename "${name}" to:`, name, { okLabel: "Rename" });
      if (next == null) return; // cancelled
      const r = await renameKeybox(name, next, files);
      if (!r.ok) { toast("Rename failed: " + (r.error || "unknown error")); return; }
      toast("Renamed to " + r.name);
      return refresh();
    },

    async delete(name) {
      if (!(await confirmDialog(`Delete keybox "${name}"? This cannot be undone.`))) return;
      const r = await deleteKeybox(name);
      if (!r.ok) { toast("Delete failed: " + (r.error || "unknown error")); return; }
      toast("Deleted " + (r.name || name));
      return refresh();
    },
  };

  const rkpActions = {
    async toggle(name, on) {
      // enable_rkpd. No toast: the switch is its own feedback, and refreshRkp re-reads so a failed
      // write just snaps the knob back to the value the device actually took.
      await setRkpProp(name, on);
      return refreshRkp();
    },
    async del(name) {
      // Delete an rkp_only prop. refreshRkp re-reads: on success the prop is gone and the row turns
      // into a Restore control; on failure the trash row stays. The daemon owns the live delete.
      const r = await deleteRkpProp(name);
      if (!r.ok) toast("Delete failed: " + (r.error || "unknown error"));
      return refreshRkp();
    },
    async restore(name) {
      // Put a deleted rkp_only prop back. refreshRkp re-reads: on success the Restore row turns back
      // into a trash row; on failure the Restore control stays.
      const r = await restoreRkpProp(name);
      if (!r.ok) toast("Restore failed: " + (r.error || "unknown error"));
      return refreshRkp();
    },
  };

  attachPullToRefresh(mount, refresh);

  return {
    load() {
      return refresh();
    },
  };
}
