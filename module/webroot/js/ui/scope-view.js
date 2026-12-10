// The Scope picker: a full-screen drill-in that turns a profile's opaque list of
// package strings into a browsable, searchable, sortable view of the LIVE device app list.
// It is the counterpart to config-view's editor drill-in and follows the exact same
// contract — stateless, rebuilt on every call, no imports from data/* or bridge/*. The
// controller owns all state (the fetched /packages result, the search text, the filter, the
// sort, this profile's DRAFT apps array) and hands a fresh snapshot in on every intent; this
// file only paints it and calls back through `actions`. It never writes into the profile —
// the controller mutates a draft and asks to save on the way out.
//
//   renderScope(host, state, actions)
//     host    the overlay content node (an .editor-host div)
//     state   { profileName, apps, packages, claimedByOther, firstAppUid,
//               search, filter, userFilter, sort, loading, error, iconUrl, requiredOwners }
//               - apps            the DRAFT entry strings (packages, pkg@user names + uid: tokens)
//               - packages        the keyAdmin("packages") result, or null while loading; each
//                                 row carries uid/userId/packages/label/system/launchable/enabled
//                                 plus the usage columns installTime/freq/lastUsed/recent, and
//                                 packages.users lists the device's Android users
//               - claimedByOther  Map(entry -> owning profile name) for entries already claimed
//                                 by ANOTHER profile (greyed out and inert here)
//               - firstAppUid     Process.FIRST_APPLICATION_UID; a uid whose APP id (uid % 100000,
//                                 so the test holds in a secondary user too) is below it warns
//               - filter          "user" | "system" (User is default)
//               - userFilter      an Android user id to show alone, or null for every user
//               - sort            "freq" | "recent" | "name" | "install"
//               - iconUrl         fn(pkg, userId) -> a daemon /icon URL string, or null before the
//                                 admin token is in hand; the row <img> falls back to a letter-avatar
//     actions { onClose (leave — asks to keep changes if any), onDone (commit + leave),
//               onToggleApp(entry), onSetSearch(text), onSearchSubmit(),
//               onSetFilter(id), onSetUserFilter(id|null), onOpenSort(), onClearUsage() }
//
// One app installed in several Android users is several rows — its work-profile copy runs under its
// own uid and is a separate caller to keystore, so it is targeted separately. A row therefore
// selects the entry naming ITS user: "com.foo" in the primary user, "com.foo@10" in user 10.
//
// Selecting a normal app toggles that PACKAGE-NAME entry (the primary, sorted package), never a
// uid: token — uid tokens are advanced and only ever added/removed manually, or removed from
// the folded "In scope" section here. Required Google components are pinned by the controller.

import { el, clear, svgIcon, ICON_SEARCH, ICON_SORT } from "./dom.js";
import { UID_RE, entryToken, splitEntry } from "../domain/schema.js";

const SEARCH_ID = "scope-search-input";
const REQUIRED_SCOPE_PACKAGES = new Map([
  ["com.android.vending", "Google Play Store"],
  ["com.google.android.gms", "Google Play services"],
]);

// Keep the three high-value scopes in a stable order. Counts are populated from the
// current inventory below so users can see the size of each group before switching.
const FILTERS = [
  { id: "user", label: "User" },
  { id: "system", label: "System" },
];

// A stable, pleasant avatar colour from any string: a tiny rolling hash into a hue, with fixed
// saturation/lightness so white avatar text always reads. This is the one place a literal colour
// is computed (an hsl()) rather than read from a token — an avatar tint is inherently per-item
// and cannot come from the small theme palette.
function hashColor(str) {
  let h = 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 52% 42%)`;
}

// The avatar glyph: first letter of the label (or package, or "?"), uppercased.
function avatarLetter(label, pkg) {
  const src = (label && label.trim()) || pkg || "?";
  const ch = src.trim().charAt(0);
  return /[a-z0-9]/i.test(ch) ? ch.toUpperCase() : "#";
}

// The apps[] entries that would select this row — one per package it groups, each naming the row's
// Android user. The first is the primary: what a plain tap adds.
function rowEntries(row) {
  return (row.packages || []).map((p) => entryToken(p, row.userId || 0));
}

// The user a row belongs to, as the picker shows it. `users` is the daemon's list; an id missing
// from it (a profile removed between two fetches) still gets an honest "user N" rather than nothing.
function userOf(row, users) {
  const id = row.userId || 0;
  const found = (users || []).find((u) => u.id === id);
  return found || { id, name: id === 0 ? "Owner" : "User " + id, managed: false };
}

export function renderScope(host, state, actions) {
  const focus = captureFocus(host);
  clear(host);

  const {
    profileName, apps = [], packages = null, claimedByOther = new Map(),
    firstAppUid = 10000, search = "", filter = "user", userFilter = null, sort = "freq",
    loading = false, error = null,
    requiredOwners = new Map(),
  } = state;
  const iconUrl = typeof state.iconUrl === "function" ? state.iconUrl : () => null;
  const sortName = ({ freq: "Frequency", recent: "Recently used", name: "Name", install: "Install time" })[sort] || "Frequency";
  // An older daemon answers /packages without `users`; then every row is user 0 and no user
  // segmented control is drawn, which is exactly the single-user device's view too.
  const users = (packages && Array.isArray(packages.users)) ? packages.users : [];

  const appsSet = new Set(apps);
  // ---- header ----------------------------------------------------------
  host.appendChild(el("div", { class: "drill-head scope-head" }, [
    el("button", { class: "iconbtn", type: "button", "aria-label": "Back to profile", onclick: () => actions.onClose() }, [
      el("span", { class: "chevron-left", "aria-hidden": "true" }),
    ]),
    el("div", { class: "scope-heading-copy" }, [
      el("h1", { class: "drill-title", text: "Target apps", tabindex: "-1" }),
      el("p", { class: "scope-heading-subtitle", text: profileName }),
    ]),
  ]));

  const body = el("div", { class: "drill-body" });

  // ---- search row: a decorative search mark, clear action, and trailing sort button ----
  const searchInput = el("input", {
    id: SEARCH_ID, class: "input scope-search-input", type: "search", value: search,
    placeholder: "Search apps or packages…",
    autocapitalize: "off", autocorrect: "off", spellcheck: "false",
    oninput: (e) => actions.onSetSearch(e.target.value),
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); actions.onSearchSubmit(); } },
  });
  body.appendChild(el("div", { class: "scope-search" }, [
    el("div", { class: "scope-search-field" }, [
      el("span", { class: "scope-search-mark", "aria-hidden": "true" }, [
        svgIcon(ICON_SEARCH, { size: 18 }),
      ]),
      searchInput,
      search ? el("button", { type: "button", class: "scope-clear-btn", "aria-label": "Clear search", title: "Clear search", onclick: () => { actions.onSetSearch(""); actions.onSearchSubmit(); } }, "×") : null,
      el("button", { type: "button", class: "scope-sort-btn", "aria-label": "Sort apps: " + sortName, title: "Sort by " + sortName, onclick: () => actions.onOpenSort() }, [
        svgIcon(ICON_SORT, { size: 18 }),
      ]),
    ]),
  ]));

  // The live inventory is reused for filter counts, the pinned/orphan calculation and the list.
  const installed = (packages && Array.isArray(packages.apps)) ? packages.apps : [];
  const q = search.trim().toLowerCase();
  const countable = installed
    .filter((row) => userFilter == null || (row.userId || 0) === userFilter)
    .filter((row) => matchSearch(row, q, userOf(row, users)));
  const filterCounts = {
    user: countable.filter((row) => matchFilter(row, "user")).length,
    system: countable.filter((row) => matchFilter(row, "system")).length,
  };

  // ---- group filter: full-width segmented, each seg spanning evenly -----
  body.appendChild(el("div", { class: "segmented scope-filters" },
    FILTERS.map((f) => el("button", {
      type: "button", class: "seg" + (filter === f.id ? " on" : ""),
      "aria-pressed": filter === f.id ? "true" : "false",
      onclick: () => actions.onSetFilter(f.id),
    }, [
      el("span", { class: "scope-filter-label", text: f.label }),
      el("span", { class: "scope-filter-count", text: String(filterCounts[f.id] || 0) }),
    ]))));

  // ---- user filter: only on a device that HAS more than one user ---------
  // A work profile roughly doubles the list, and the same app then appears once per user, so the
  // narrowing control earns its row there — and is absent (identical to the old UI) everywhere else.
  if (users.length > 1) {
    const segs = [{ id: null, label: "All users" }].concat(
      users.map((u) => ({ id: u.id, label: u.name })));
    body.appendChild(el("div", { class: "segmented scope-users" },
      segs.map((s) => el("button", {
        type: "button", class: "seg" + (userFilter === s.id ? " on" : ""),
        "aria-pressed": userFilter === s.id ? "true" : "false",
        title: s.id == null ? "Show apps from every Android user" : "Show only user " + s.id,
        onclick: () => actions.onSetUserFilter(s.id),
      }, s.label))));
  }

  // ---- loading / error short-circuits ---------------------------------
  if (loading) {
    body.appendChild(el("div", { class: "scope-status" }, [
      el("span", { class: "spinner" }), el("span", { class: "muted", text: "Reading installed apps…" }),
    ]));
  } else if (error) {
    body.appendChild(el("div", { class: "banner error" }, [
      el("div", { text: "Could not read the device app list" }),
      el("div", { class: "muted small", text: String(error) }),
    ]));
  }

  // Entries, not bare package names: "com.foo" is installed only if user 0 has it, and the pinned
  // section below decides what to show from exactly that distinction.
  const installedEntries = new Set();
  const installedUids = new Set();
  for (const row of installed) {
    installedUids.add(row.uid);
    rowEntries(row).forEach((e) => installedEntries.add(e));
  }

  // The visible rows: search + group filter, then sorted. Computed once so the ops row and the
  // list share exactly the same set (the ops act only on what the user can see).
  const selectedCache = new Map();
  const inScope = (row) => {
    if (!selectedCache.has(row)) selectedCache.set(row, isSelected(row, appsSet));
    return selectedCache.get(row);
  };
  const rows = installed
    .filter((row) => userFilter == null || (row.userId || 0) === userFilter)
    .filter((row) => matchSearch(row, q, userOf(row, users)))
    .filter((row) => matchFilter(row, filter, inScope(row)))
    // Selected rows float to the top; sorting is kept as one stable comparator.
    .sort((a, b) => (Number(inScope(b)) - Number(inScope(a))) || compareRows(a, b, sort));

  // ---- folded unavailable selections ----------------------------------
  // Never compare saved entries against an empty cache: until the live inventory has arrived,
  // there is no evidence that any saved package is uninstalled.
  const orphans = packages ? apps.filter((entry) => {
    if (UID_RE.test(entry)) return !installedUids.has(Number(entry.slice(4)));
    return !installedEntries.has(entry);
  }) : [];
  if (orphans.length) {
    const disclosure = el("details", { class: "scope-pinned" });
    disclosure.appendChild(el("summary", { class: "scope-pinned-summary" }, [
      el("span", { text: "In scope" }),
      el("span", { class: "scope-pinned-count", text: String(orphans.length) }),
      el("span", { class: "scope-pinned-chevron", "aria-hidden": "true" }),
    ]));
    disclosure.appendChild(el("div", { class: "scope-pinned-list" }, orphans.map((entry) => {
      const isUid = UID_RE.test(entry);
      const { pkg } = splitEntry(entry);
      const required = REQUIRED_SCOPE_PACKAGES.has(pkg);
      const displayName = isUid ? "UID " + entry.slice(4) : pkg;
      return el("div", {
        class: "scope-unavailable-row" + (required ? " required" : ""),
        title: required ? displayName + " is required" : displayName,
      }, [
        el("span", { class: "scope-unavailable-name", text: displayName }),
        el("span", { class: "scope-unavailable-state", text: required ? "Required · not installed" : (isUid ? "UID unavailable" : "Not installed") }),
        required ? el("span", { class: "scope-required-tag", text: "Required" }) : el("button", {
          type: "button", class: "scope-unavailable-remove", "aria-label": "Remove unavailable app",
          text: "Remove", onclick: () => actions.onToggleApp(entry),
        }),
      ]);
    })));
    body.appendChild(disclosure);
  }

  // ---- the main list ---------------------------------------------------
  let deferredRows = null;
  if (!loading && packages) {
    // Suppress the "nothing here" card when the selected group's only picks are orphans — they are
    // already shown in the folded section above.
    const orphansShown = !q && orphans.length > 0;
    if (!rows.length && !orphansShown) {
      body.appendChild(el("div", { class: "card empty scope-empty" }, [
        el("span", { class: "scope-empty-mark", "aria-hidden": "true", text: q ? "⌕" : "□" }),
        el("p", { class: "muted", text: emptyText(filter, installed.length, q) }),
        q ? el("button", { type: "button", class: "btn ghost", text: "Clear search", onclick: () => { actions.onSetSearch(""); actions.onSearchSubmit(); } }) : null,
      ]));
    } else if (rows.length) {
      const list = el("div", { class: "scope-list" });
      body.appendChild(list);
      deferredRows = { list, rows, context: { appsSet, claimedByOther, firstAppUid, iconUrl, requiredOwners, profileName, users, showUser: users.length > 1 }, actions };
    }
  }

  host.appendChild(body);
  if (deferredRows) appendRowsInFrames(deferredRows.list, deferredRows.rows, deferredRows.context, deferredRows.actions);

  // ---- footer: live count + Done --------------------------------------
  host.appendChild(el("div", { class: "drill-foot" }, [
    el("span", { class: "status" }, [
      el("span", { class: "dot ok" }),
      el("span", { class: "muted small", text: apps.length + " selected" }),
    ]),
    el("button", { class: "btn primary", text: "Done", onclick: () => actions.onDone() }),
  ]));

  restoreFocus(focus);
}

// Build the visible list in small frames. The first batch appears immediately; large inventories
// continue populating without one long main-thread task that makes WebView feel frozen.
function appendRowsInFrames(list, rows, context, actions) {
  let index = 0;
  const batchSize = 36;
  const appendBatch = () => {
    if (!list.isConnected) return;
    const fragment = document.createDocumentFragment();
    const end = Math.min(index + batchSize, rows.length);
    for (; index < end; index++) fragment.appendChild(scopeRow(rows[index], context, actions));
    list.appendChild(fragment);
    if (index < rows.length) {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(appendBatch);
      else setTimeout(appendBatch, 16);
    }
  };
  appendBatch();
}

// The empty-list line, worded for the active group so it never reads as an error.
function emptyText(filter, total, q) {
  if (!total) return "No apps found on the device.";
  if (q) return "No apps match “" + q + "”.";
  if (filter === "user") return "No user apps found.";
  if (filter === "system") return "No system apps found.";
  return "No apps match.";
}

// Is this uid-row currently in scope — by one of its entries (each naming this row's user), or by
// a uid: token?
function isSelected(row, appsSet) {
  if (appsSet.has("uid:" + row.uid)) return true;
  return rowEntries(row).some((e) => appsSet.has(e));
}

function matchSearch(row, q, user) {
  if (!q) return true;
  if (row.label && row.label.toLowerCase().includes(q)) return true;
  if (String(row.uid).includes(q)) return true;
  // The user is searchable by name and by its entry suffix, so "@10" and "work" both narrow to it.
  if (user && user.name && user.name.toLowerCase().includes(q)) return true;
  return rowEntries(row).some((e) => e.toLowerCase().includes(q));
}

function matchFilter(row, filter) {
  const isUser = row.launchable && !row.system;
  if (filter === "user") return isUser;
  if (filter === "system") return row.system || !row.launchable;
  return true;
}

// Whom does this row belong to elsewhere? Any of its entries or its uid token; null if free. The
// entries carry the row's user, so another profile holding the SAME app in a DIFFERENT user does
// not claim this row — two users' copies are two callers and may legitimately sit apart.
function claimOf(row, claimedByOther) {
  for (const e of rowEntries(row)) if (claimedByOther.has(e)) return claimedByOther.get(e);
  if (claimedByOther.has("uid:" + row.uid)) return claimedByOther.get("uid:" + row.uid);
  return null;
}

// The list order, per the chosen sort. Frequency and install/recency are numeric with a label
// tiebreak so equal-usage apps still read alphabetically; Name is a pure locale compare. The
// Recent GROUP is a filter, not a sort — it can be viewed in any of these orders.
function compareRows(a, b, sort) {
  if (sort === "name") return byLabel(a, b);
  if (sort === "recent") return (b.lastUsed || 0) - (a.lastUsed || 0) || byLabel(a, b);
  if (sort === "install") return (b.installTime || 0) - (a.installTime || 0) || byLabel(a, b);
  return (b.freq || 0) - (a.freq || 0) || byLabel(a, b); // "freq" (default)
}

function byLabel(a, b) {
  return String(a.label || "").localeCompare(String(b.label || ""));
}

// One tappable row for a uid. Selecting toggles the primary package-name entry (or, when the row
// is already selected via a specific package / uid token, that same entry, so a tap truly
// un-selects). A row already owned by another profile is greyed out and inert.
//
// A row is either selected here, claimed by another profile, or available to select.
function scopeRow(row, ctx, actions) {
  const {
    appsSet, claimedByOther, firstAppUid, iconUrl, requiredOwners = new Map(), profileName,
    users = [], showUser = false,
  } = ctx;
  const pkgs = (row.packages || []).slice();
  const entries = rowEntries(row);
  const primary = entries[0] || ("uid:" + row.uid);
  const label = row.label || "Unnamed app";
  const user = userOf(row, users);

  const selectedByPkg = entries.find((e) => appsSet.has(e));
  const selectedByUid = appsSet.has("uid:" + row.uid);
  const requiredPackage = pkgs.find((pkg) => REQUIRED_SCOPE_PACKAGES.has(pkg));
  const required = !!requiredPackage;
  const requiredOwner = requiredPackage ? requiredOwners.get(requiredPackage) : null;
  const requiredHere = required && requiredOwner === profileName;
  const selected = !!selectedByPkg || selectedByUid || requiredHere;

  const claimedBy = claimOf(row, claimedByOther);
  // Asked of the app id, not the raw uid: user 10's system_server is uid 1001000, which is above
  // firstAppUid yet every bit as privileged as user 0's 1000.
  const lowUid = row.uid % 100000 < firstAppUid;

  // The entry a tap acts on: the package/token that is selected (to remove it) or the primary
  // package (to add it).
  const toggleEntry = selectedByPkg || (selectedByUid ? ("uid:" + row.uid) : primary);

  const pills = [];
  // Which user this copy of the app lives in — drawn only where the device actually has more than
  // one, so a single-user phone keeps the row it always had.
  if (showUser)
    pills.push(el("span", {
      class: "pill scope-user" + (user.managed ? " managed" : ""),
      title: "Installed for user " + user.id + (user.managed ? " (work profile)" : ""),
      text: user.name,
    }));
  if (lowUid) pills.push(el("span", { class: "pill warn scope-pill", text: "system uid" }));
  if (claimedBy) pills.push(el("span", { class: "chip small scope-claimed", text: "in " + claimedBy }));
  if (required) pills.push(el("span", { class: "pill scope-required-pill", text: requiredOwner && requiredOwner !== profileName ? "Required · " + requiredOwner : "Required" }));
  if (row.recent) pills.push(el("span", { class: "scope-recent-dot", title: "Requested a key since boot", "aria-label": "recent" }));
  if (row.freq > 0) pills.push(el("span", { class: "scope-freq", title: row.freq + " key requests recorded", text: fmtFreq(row.freq) }));

  const cls = "scope-row" + (selected ? " selected" : "") + (claimedBy ? " claimed" : "");

  const title = claimedBy ? "Already targeted by profile " + claimedBy : label;

  return el("button", {
    type: "button", class: cls + (requiredHere ? " required" : ""), disabled: !!claimedBy || required,
    "aria-pressed": selected ? "true" : "false",
    "aria-label": label + (required ? (requiredOwner && requiredOwner !== profileName ? ", required in " + requiredOwner : ", required") : selected ? ", selected" : claimedBy ? ", assigned to " + claimedBy : ", not selected"),
    title,
    onclick: claimedBy ? null : () => actions.onToggleApp(toggleEntry),
  }, [
    iconEl(row, pkgs[0] || primary, label, iconUrl),
    el("span", { class: "scope-meta" }, [
      el("span", { class: "scope-label" }, [
        el("span", { class: "scope-name", text: label || "Unnamed app" }),
        ...pills,
      ]),
    ]),
    el("span", { class: "scope-check" + (selected ? " on" : ""), "aria-hidden": "true" }),
  ]);
}

// Fetching an app icon is now a root-exec round-trip (the daemon lives behind a root-only unix
// socket, so there is no <img src> URL). To keep the list cheap we still load lazily: each icon wrap
// carries a loader that a shared IntersectionObserver fires once, when the row nears the viewport.
const ICON_LOAD_LIMIT = 3;
const iconLoadQueue = [];
let activeIconLoads = 0;
function queueIconLoad(load) {
  iconLoadQueue.push(load);
  drainIconQueue();
}
function drainIconQueue() {
  while (activeIconLoads < ICON_LOAD_LIMIT && iconLoadQueue.length) {
    const load = iconLoadQueue.shift();
    activeIconLoads++;
    Promise.resolve().then(load).catch(() => {}).finally(() => {
      activeIconLoads--;
      drainIconQueue();
    });
  }
}

const iconObserver =
  typeof IntersectionObserver === "function"
    ? new IntersectionObserver(
        (entries, obs) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            obs.unobserve(e.target);
            const load = e.target._loadIcon;
            if (load) queueIconLoad(load);
          }
        },
        { rootMargin: "200px" },
      )
    : null;

// The lazy app icon: a letter-avatar shows immediately (before, and instead of a missing/failed
// icon); the real icon is fetched as a data: URL when the row scrolls into view and swapped in.
const iconCache = new Map();
const iconPending = new Map();
function iconEl(row, primary, label, iconUrl) {
  const wrap = el("span", { class: "scope-ico", "aria-hidden": "true" });
  const avatar = () => el("span", {
    class: "scope-avatar", style: "background:" + hashColor(label + "/" + row.uid), text: avatarLetter(row.label, primary),
  });
  wrap.appendChild(avatar());
  const pkg = (row.packages || [])[0];
  if (!pkg) return wrap;
  // Cache by package + Android user. Scope rows are rebuilt after taps/search, so without this
  // every interaction would repeat root IPC for icons already fetched a moment earlier.
  const userId = row.userId || 0;
  const cacheKey = userId + ":" + pkg;
  let loaded = false;
  const paint = (url) => {
    if (!url) return;
    const img = el("img", {
      class: "scope-ico-img", decoding: "async", alt: "", src: url,
      onerror: () => { if (img.parentNode) img.replaceWith(avatar()); },
    });
    const cur = wrap.firstChild;
    if (cur) cur.replaceWith(img); else wrap.appendChild(img);
  };
  const load = () => {
    if (loaded) return;
    loaded = true;
    if (iconCache.has(cacheKey)) { paint(iconCache.get(cacheKey)); return; }
    let pending = iconPending.get(cacheKey);
    if (!pending) {
      pending = new Promise((resolve) => {
        queueIconLoad(async () => {
          try {
            const url = await iconUrl(pkg, userId);
            if (url) iconCache.set(cacheKey, url);
            resolve(url || null);
          } catch (_) { resolve(null); }
        });
      });
      iconPending.set(cacheKey, pending);
      pending.finally(() => iconPending.delete(cacheKey));
    }
    pending.then(paint);
  };
  wrap._loadIcon = load;
  if (iconObserver) iconObserver.observe(wrap);
  else load();
  return wrap;
}

// A compact frequency label: raw under 1k, else "1.2k" so a busy app's badge stays narrow.
function fmtFreq(n) {
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, "") + "k";
}

// ---- focus retention across the stateless rebuild -----------------------
// Only the search input needs it (typing re-renders the whole page); mirror the config-view
// pattern so the caret and selection survive.
function captureFocus(container) {
  const active = document.activeElement;
  const id = active && container.contains(active) ? active.id : null;
  let selStart = null, selEnd = null;
  try { selStart = active.selectionStart; selEnd = active.selectionEnd; } catch { /* not a text input */ }
  return { id, selStart, selEnd };
}

function restoreFocus(f) {
  if (!f.id) return;
  const again = document.getElementById(f.id);
  if (!again) return;
  again.focus({ preventScroll: true });
  try { if (f.selStart != null) again.setSelectionRange(f.selStart, f.selEnd); } catch { /* not selectable */ }
}
