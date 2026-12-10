import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("profile editor receives harvest state before reading the device boot hash", () => {
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  assert.match(controller, /resolved:\s*resolvedLevels\(\),\s*harvest\s*,/);
  assert.match(view, /resolved\s*=\s*\{\}\s*,\s*harvest\s*=\s*null/);
  assert.match(view, /deviceHash:\s*harvest\s*&&/);
});


test("target apps has a quick-access card on the profile list", () => {
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  assert.match(view, /target-apps-card/);
  assert.match(view, /actions\.onManageApps\(name\)/);
  assert.match(controller, /onManageApps\(name\) \{ openScope\(name\); \}/);
  assert.match(controller, /if \(editing\) renderEditor\(\); else renderList\(\)/);
});

test("scope picker opens from the profile list and has no Recent filter", () => {
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const configView = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  assert.match(controller, /let scopeFilter = "user"/);
  assert.match(controller, /scopeFilter = "user"/);
  assert.match(scope, /\{ id: "user", label: "User" \},\s*\{ id: "system", label: "System" \}/);
  assert.doesNotMatch(scope, /\{ id: "selected", label: "Selected" \}/);
  assert.doesNotMatch(scope, /\{ id: "recent", label: "Recent" \}/);
  assert.doesNotMatch(configView, /\{ id: "apps", title: "Target apps" \}/);
});


test("profile list gives context, a useful empty state, and a labelled direct app action", () => {
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.doesNotMatch(view, /names\.length \+ \(names\.length === 1 \? " profile"/);
  assert.match(view, /profile-list-card/);
  assert.match(view, /text: "Add profile"/);
  assert.match(view, /add-profile-disclosure/);
  assert.doesNotMatch(view, /appCount \+ \(appCount === 1 \? " app"/);
  assert.match(view, /aria-label": "Manage target apps for "/);
  assert.match(css, /\.add-profile-disclosure/);
  assert.match(css, /\.target-apps-manage/);
});

test("scope picker uses a clean app-list layout without bulk action controls", () => {
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(scope, /scope-filter-count/);
  assert.match(scope, /aria-label": "Clear search"/);
  assert.match(scope, /Sort apps: " \+ sortName/);
  assert.match(scope, /scope-pinned-summary/);
  assert.doesNotMatch(scope, /scope-ops-card|Select all|Invert|scope-package/);
  assert.match(css, /\.scope-search, \.scope-filters, \.scope-users\s*\{[^}]*position: static/s);
  assert.match(css, /\.scope-row\s*\{[^}]*border-radius: 15px/s);
});

test("scope waits for the live package inventory before marking saved entries unavailable", () => {
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  assert.match(scope, /const orphans = packages \? apps\.filter/);
  assert.match(controller, /packagesCache = null;[\s\S]*rescanThenFetch\(session\)/);
});

test("Google Play Store and Play services are protected required scope entries", () => {
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  assert.match(controller, /REQUIRED_SCOPE_PACKAGES = \["com\.android\.vending", "com\.google\.android\.gms"\]/);
  assert.match(controller, /function ensureRequiredScopeEntries/);
  assert.match(controller, /if \(isRequiredScopeEntry\(entry\)\) return/);
  assert.match(scope, /Google Play Store/);
  assert.match(scope, /Google Play services/);
  assert.match(controller, /requiredScopeOwner/);
});

test("target app quick access remains outside the profile editor and is clearly actionable", () => {
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  assert.match(view, /target-apps-copy/);
  assert.match(view, /text: "Target apps"/);
  assert.match(view, /text: "Manage"/);
  assert.match(view, /actions\.onManageApps\(name\)/);
});


test("single page contains only the existing Home and Keyboxes features", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(html, /id="daemon-health-slot"/);
  assert.match(html, /id="rkp-content"/);
  assert.match(html, /id="profile-content"/);
  assert.match(html, /id="keyboxes-content"/);
  assert.match(html, /id="display-slot"/);
  assert.match(html, /id="harvest-slot"/);
  assert.doesNotMatch(html, /bottomnav|data-nav=|stored-keys-content|tab-keys|tab-system/);
  assert.match(app, /createConfig\(document\.getElementById\("profile-content"\),\s*\{/);
  assert.match(app, /createKeyboxes\(document\.getElementById\("keyboxes-content"\),/);
  assert.match(app, /createSystem\(document\.createElement\("div"\)/);
  assert.match(app, /healthMount: document\.getElementById\("daemon-health-slot"\)/);
  assert.match(app, /rkpMount: document\.getElementById\("rkp-content"\)/);
  assert.doesNotMatch(app, /createKeyadmin|stored-keys-content|NAV_ORDER/);
});

test("Home and Keyboxes load independently on the same page", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /function loadAll\(\)[\s\S]*configController\.load\(\)[\s\S]*keyboxesController\.load\(\)[\s\S]*systemController\.load\(\)/);
  assert.match(app, /systemController\.refreshUpdateView\(\)/);
});

test("Remote Key Provision is the rkpd toggle label without a standalone section title", () => {
  const view = fs.readFileSync(new URL("../js/ui/rkp-view.js", import.meta.url), "utf8");
  const data = fs.readFileSync(new URL("../js/data/rkp-io.js", import.meta.url), "utf8");
  const toggle = view.split("function toggleRow")[1].split("function activeRow")[0];
  assert.match(data, /label: "Remote Key Provisioning \(RKP\)"/);
  assert.doesNotMatch(view, /panel-title.*Remote Key Provision/);
  assert.doesNotMatch(toggle, /field-help|r\.name \+ " = "/);
});


test("single-page feature slots follow the requested order", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const ids = ["daemon-health-slot", "rkp-content", "profile-content", "keyboxes-content", "display-slot", "harvest-slot"];
  const positions = ids.map((id) => html.indexOf(`id="${id}"`));
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test("Harvest is rendered as a collapsed disclosure by default", () => {
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  assert.match(view, /el\("details", \{ class: "card harvest-disclosure" \}\)/);
  assert.match(view, /el\("summary", \{ class: "harvest-summary" \}/);
  assert.doesNotMatch(view, /harvest-disclosure[^\n]*open:/);
});


test("update notice is the first home item and only renders for a confirmed available update", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  const updateSlot = html.indexOf('id="profile-update-slot"');
  const healthSlot = html.indexOf('id="daemon-health-slot"');
  assert.ok(updateSlot >= 0 && updateSlot < healthSlot);
  assert.match(view, /state\.update\.latest && state\.update\.updateAvailable === true/);
  assert.match(view, /if \(!available\) return/);
  assert.doesNotMatch(view, /You're using the latest version/);
});

test("home section titles use a compact type scale", () => {
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /\.home-screen \.panel-title\s*\{[^}]*font-size:\s*15px/s);
  assert.match(css, /\.home-screen \.update-title\s*\{[^}]*font-size:\s*14px/s);
});


test("Keyboxes card starts collapsed, has Import in its header, and has no search input", () => {
  const view = fs.readFileSync(new URL("../js/ui/keybox-view.js", import.meta.url), "utf8");
  assert.match(view, /let keyboxesExpanded = false/);
  assert.match(view, /class: "kb-card-head"/);
  assert.match(view, /text: "Import"/);
  assert.doesNotMatch(view, /kb-search|Search keyboxes/);
});

test("device identity is folded by default when opening a profile", () => {
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  assert.match(controller, /openGroups = \{ identity: false \}/);
});

test("system dashboard keybox status shows only filename, expiry and verdict in aligned columns", () => {
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  const dashboard = view.split("function healthCard(")[1].split("// --- harvest summary")[0];
  assert.match(dashboard, /Keybox status/);
  assert.match(dashboard, /dashboard-keybox-table/);
  assert.match(dashboard, /text: "File"/);
  assert.match(dashboard, /text: "Expires"/);
  assert.match(dashboard, /text: "Status"/);
  assert.match(dashboard, /status === "revoked" \? "Banned"/);
  assert.match(dashboard, /text: expiry/);
  assert.doesNotMatch(dashboard, /dashboard-keybox-facts|Certificates|Revocation/);
  assert.match(css, /\.dashboard-keybox-row\s*\{[^}]*display: grid/s);
  assert.match(css, /grid-template-columns: minmax\(0, 1\.7fr\)/);
  assert.match(css, /dashboard-keybox-row > :first-child \{\s*text-align: left/s);
});

test("target app rows follow the reference card style with circular selection and no sticky controls", () => {
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(scope, /const cls = "scope-row"/);
  assert.match(scope, /class: "scope-check"/);
  assert.doesNotMatch(scope, /scope-package/);
  assert.match(css, /\.scope-row\s*\{[^}]*border-radius: 15px/s);
  assert.match(css, /\.scope-check\s*\{[^}]*border-radius: 50%/s);
  assert.match(css, /\.scope-search,\s*\.scope-filters,\s*\.scope-users\s*\{[^}]*position: static/s);
});

test("Display is folded by default", () => {
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  assert.match(view, /el\("details", \{ class: "card display-disclosure" \}\)/);
  assert.match(view, /class: "display-summary"/);
  assert.doesNotMatch(view, /display-disclosure[^\n]*open:/);
});

test("update notice uses a minimal single-row header", () => {
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(view, /update-card-minimal/);
  assert.match(view, /update-minimal-head/);
  assert.match(css, /\.update-minimal-head/);
  assert.doesNotMatch(view, /update-hero|update-icon|Installed version/);
});

test("profile prompt and target-app controls have compact responsive layouts", () => {
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /\.modal-actions \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/s);
  assert.match(css, /\.home-screen \.target-apps-copy \{[^}]*flex-direction: row/s);
  assert.match(css, /\.scope-row/);
});


test("legacy automatic app inclusion is removed from the profile schema and UI", () => {
  const schema = fs.readFileSync(new URL("../js/domain/schema.js", import.meta.url), "utf8");
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const field = fs.readFileSync(new URL("../js/ui/field.js", import.meta.url), "utf8");
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  assert.doesNotMatch(schema, /autoIncludeNewApps/);
  assert.doesNotMatch(scope, /autoInclude|autoOwner|autoInfo|autoMine|autoOther/);
  assert.doesNotMatch(field, /autoInclude|autoCount/);
  assert.match(controller, /delete p\.autoIncludeNewApps/);
  assert.match(controller, /persistLegacyMigration/);
});

test("saved but uninstalled package entries show their package name", () => {
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  assert.match(scope, /const displayName = isUid \? "UID " \+ entry\.slice\(4\) : pkg/);
  assert.doesNotMatch(scope, /: "Unavailable app"/);
});

test("config backup and restore is folded at the end of Home", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  assert.ok(html.indexOf('id="config-backup-slot"') > html.indexOf('id="harvest-slot"'));
  assert.match(controller, /el\("details", \{ class: "card config-backup-card" \}\)/);
  assert.match(controller, /text: "Export config"/);
  assert.match(controller, /text: "Restore config"/);
  assert.match(controller, /validateConfig\(imported\)/);
  assert.match(controller, /t\("Restore \{count\} profiles\? This replaces the current configuration\."\)/);
});

test("theme override is persisted while an unset preference follows the system", () => {
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /localStorage\.getItem\(THEME_STORAGE_KEY\)/);
  assert.match(app, /localStorage\.setItem\(THEME_STORAGE_KEY/);
  assert.match(app, /systemTheme\(\)/);
  assert.match(app, /if \(!savedTheme\(\)\) paintTheme\(\)/);
});

test("Hindi is removed from the language picker and current phrase translations are contextual", () => {
  const i18n = fs.readFileSync(new URL("../js/ui/i18n.js", import.meta.url), "utf8");
  assert.doesNotMatch(i18n, /\bhi:\s*\{/);
  assert.match(i18n, /Whole-phrase UI copy/);
  assert.match(i18n, /'Config backup & restore'/);
});


test("language preference is restored from local storage and saved on selection", () => {
  const i18n = fs.readFileSync(new URL("../js/ui/i18n.js", import.meta.url), "utf8");
  assert.match(i18n, /const storageKey = 'teesim-language'/);
  assert.match(i18n, /localStorage\.getItem\(storageKey\)/);
  assert.match(i18n, /localStorage\.setItem\(storageKey, code\)/);
});
test("System Dashboard lists each keybox with only filename, expiry and validity verdict", () => {
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  const controller = fs.readFileSync(new URL("../js/controllers/keybox-controller.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(view, /Keybox status/);
  assert.match(view, /dashboard-keybox-table/);
  assert.match(view, /text: "File"/);
  assert.match(view, /text: "Expires"/);
  assert.match(view, /text: "Status"/);
  assert.match(view, /status === "revoked" \? "Banned"/);
  assert.doesNotMatch(view, /facts\.push|Certificates|Revocation/);
  assert.match(controller, /function validityDetails\(data\)/);
  assert.match(controller, /const revocation = revoked \? "Revoked"/);
  assert.match(controller, /void loadValidity\(\)/);
  assert.match(css, /\.dashboard-keybox-table/);
});

test("scope picker avoids a blocking rescan on open and progressively paints app rows", () => {
  const controller = fs.readFileSync(new URL("../js/controllers/config-controller.js", import.meta.url), "utf8");
  const scope = fs.readFileSync(new URL("../js/ui/scope-view.js", import.meta.url), "utf8");
  const open = controller.split("function openScope(name)")[1].split("// Pull-to-refresh")[0];
  assert.doesNotMatch(open, /rescanThenFetch/);
  assert.match(controller, /rescanThenFetch\(scopeSessionGen\)/);
  assert.match(scope, /function appendRowsInFrames/);
  assert.match(scope, /const batchSize = 36/);
  assert.match(scope, /const ICON_LOAD_LIMIT = 3/);
  assert.match(scope, /const iconCache = new Map\(\)/);
});

test("theme and language controls are icon-only while retaining accessible labels", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = fs.readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(html, /id="language-icon"/);
  assert.match(html, /id="theme-icon"/);
  assert.doesNotMatch(html, /language-current|theme-label/);
  assert.match(app, /aria-label.*Switch between light and dark theme/);
  assert.match(app, /languageTrigger\.setAttribute\("aria-label"/);
});



test("Add profile is folded by default and profile rows stay on one line", () => {
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(view, /el\("details", \{ class: "add-profile-disclosure" \}/);
  assert.match(view, /text: "Create profile"/);
  assert.doesNotMatch(view, /class: "list-sub"/);
  assert.doesNotMatch(view, /appCount \+ " selected"/);
  assert.match(css, /\.profile-entry \{[^}]*overflow: hidden[^}]*border-radius/s);
});

test("keybox validity uses the existing daemon inspection verdict", () => {
  const view = fs.readFileSync(new URL("../js/ui/keybox-view.js", import.meta.url), "utf8");
  const controller = fs.readFileSync(new URL("../js/controllers/keybox-controller.js", import.meta.url), "utf8");
  const validity = fs.readFileSync(new URL("../js/domain/keybox-validity.js", import.meta.url), "utf8");
  assert.match(validity, /export function classifyKeyboxValidity/);
  assert.match(validity, /certs\.some\(\(cert\) => cert\.expired\)/);
  assert.match(validity, /keys\.some\(\(key\) => key\.revoked\)/);
  assert.match(validity, /label: "Valid"/);
  assert.match(controller, /keyAdmin\("keyboxInspect", \{ name \}\)/);
  assert.match(controller, /classifyKeyboxValidity\(data\)/);
  assert.match(view, /keybox-validity/);
});

test("profile editor explains mandatory app scope and profile routing", () => {
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  assert.match(view, /Select at least one app before saving/);
  assert.match(view, /Each app or package can belong to only one profile/);
  assert.match(view, /text: "Manage apps"/);
  assert.match(view, /text: selectedApps \? selectedApps/);
});

test("profile cards identify profiles without patch/generation chips", () => {
  const view = fs.readFileSync(new URL("../js/ui/config-view.js", import.meta.url), "utf8");
  const list = view.split("export function renderProfileList")[1].split("// ---- the editor drill-in")[0];
  assert.match(list, /class: "profile-kind", text: "profile"/);
  assert.doesNotMatch(list, /getPath\(profile, \["mode"\]\)/);
});

test("language icon is centered inside its circular control", () => {
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /\.language-trigger #language-icon \{ display: grid; place-items: center/);
  assert.match(css, /\.language-trigger #language-icon svg \{ display: block; margin: 0/);
});

test("system dashboard is collapsed by default and reveals concise service and keybox details", () => {
  const view = fs.readFileSync(new URL("../js/ui/system-view.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(view, /el\("details", \{ class: "card health-card system-dashboard" \}\)/);
  assert.match(view, /class: "dashboard-summary"/);
  assert.match(view, /class: "dashboard-content"/);
  assert.match(view, /class: "dashboard-service-row"/);
  assert.match(view, /class: "dashboard-keybox-table"/);
  assert.doesNotMatch(view, /system-dashboard[^\n]*open:/);
  assert.match(view, /const wasHealthOpen = oldHealth\.open[\s\S]*nextHealth\.open = wasHealthOpen/);
  assert.match(css, /\.system-dashboard > \.dashboard-summary/);
  assert.match(css, /\.system-dashboard\[open\]/);
});


test("keybox import file picker accepts XML files from Android document providers", () => {
  const view = fs.readFileSync(new URL("../js/ui/keybox-view.js", import.meta.url), "utf8");
  assert.match(view, /accept: "\*\/\*"/);
  assert.match(view, /"aria-label": "Choose keybox XML file"/);
  assert.match(view, /class: "file-picker-input", type: "file"/);
  assert.match(view, /class: "file-picker-input"[\s\S]*onchange:/);
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /\.keybox-import \.file-picker-input \{[^}]*position: static/s);
  assert.match(css, /\.keybox-import \.file-picker-input \{[^}]*opacity: 1/s);
  const controller = fs.readFileSync(new URL("../js/controllers/keybox-controller.js", import.meta.url), "utf8");
  assert.match(controller, /reader\.readAsText\(file\)/);
});

test("profile cards use a continuous parent shadow outline without clipping", () => {
  const css = fs.readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  const fix = css.split("/* Profile card border: avoid Android WebView clipping")[1];
  assert.ok(fix, "final profile outline override exists");
  assert.match(fix, /\.home-screen \.profile-entry\s*\{[^}]*overflow:\s*visible !important[^}]*box-shadow:\s*0 0 0 1px var\(--line\) !important/s);
  assert.match(fix, /\.home-screen \.profile-entry::before,[\s\S]*?display:\s*none !important/s);
  assert.match(fix, /\.home-screen \.profile-entry > \.list-row\s*\{[^}]*border:\s*0 !important/s);
  assert.match(fix, /\.home-screen \.profile-entry > \.target-apps-card\s*\{[^}]*border-top:\s*1px solid var\(--line\) !important/s);
});
