// Composition root: the existing Home and Keyboxes features share one scrollable page.
// Their controllers and feature behavior remain separate; only the page navigation is removed.

import { create as createConfig } from "./controllers/config-controller.js";
import { create as createKeyboxes } from "./controllers/keybox-controller.js";
import { create as createSystem } from "./controllers/system-controller.js";
import { getLanguage, getLocales, setLanguage, translateStatic, t } from "./ui/i18n.js";
import { svgIcon } from "./ui/dom.js";

console.log("[app] boot ua=%o href=%o", navigator.userAgent, location.href);
window.addEventListener("error", (e) => {
  console.error("[app] uncaught error: %o at %s:%d:%d", e.message, e.filename, e.lineno, e.colno, e.error);
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("[app] unhandled promise rejection:", e.reason);
});

// Language selection is local and works without network access.
const languagePicker = document.getElementById("language-picker");
const languageTrigger = document.getElementById("language-trigger");
const languageMenu = document.getElementById("language-menu");
const languageIcon = document.getElementById("language-icon");
const localeItems = getLocales();
const ICON_GLOBE = [{ tag: "circle", cx: 12, cy: 12, r: 9 }, { d: "M3 12h18" }, { d: "M12 3a15 15 0 0 1 0 18" }, { d: "M12 3a15 15 0 0 0 0 18" }];
const ICON_MOON = [{ d: "M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.7 8.7 0 1 0 20.5 14.2Z" }];
const ICON_SUN = [{ tag: "circle", cx: 12, cy: 12, r: 4 }, { d: "M12 2v2" }, { d: "M12 20v2" }, { d: "m4.93 4.93 1.42 1.42" }, { d: "m17.65 17.65 1.42 1.42" }, { d: "M2 12h2" }, { d: "M20 12h2" }, { d: "m4.93 19.07 1.42-1.42" }, { d: "m17.65 6.35 1.42-1.42" }];

// Follow Android's theme until the user chooses an explicit override.
const THEME_STORAGE_KEY = "teesim-theme";
const themeToggle = document.getElementById("theme-toggle");
const themeIcon = document.getElementById("theme-icon");
function systemTheme() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function savedTheme() {
  try { const value = localStorage.getItem(THEME_STORAGE_KEY); return value === "dark" || value === "light" ? value : null; }
  catch (_) { return null; }
}
function paintTheme() {
  const preference = savedTheme();
  if (preference) document.documentElement.dataset.theme = preference;
  else delete document.documentElement.dataset.theme;
  const effective = preference || systemTheme();
  themeIcon.replaceChildren(svgIcon(effective === "dark" ? ICON_SUN : ICON_MOON, { size: 19 }));
  themeToggle.setAttribute("aria-pressed", effective === "dark" ? "true" : "false");
  themeToggle.setAttribute("aria-label", t("Switch between light and dark theme"));
  themeToggle.title = t("Switch between light and dark theme");
}
themeToggle.addEventListener("click", () => {
  const nextTheme = (savedTheme() || systemTheme()) === "dark" ? "light" : "dark";
  try { localStorage.setItem(THEME_STORAGE_KEY, nextTheme); } catch (_) {}
  paintTheme();
});
if (window.matchMedia) {
  const systemPreference = window.matchMedia("(prefers-color-scheme: dark)");
  systemPreference.addEventListener?.("change", () => { if (!savedTheme()) paintTheme(); });
}
paintTheme();

function paintLanguageMenu() {
  const active = getLanguage();
  const activeLocale = (localeItems.find((item) => item.code === active) || localeItems[0]).name;
  languageIcon.replaceChildren(svgIcon(ICON_GLOBE, { size: 19 }));
  languageTrigger.setAttribute("aria-label", t("Language") + ": " + activeLocale);
  languageTrigger.title = t("Language") + ": " + activeLocale;
  languageMenu.replaceChildren();
  for (const locale of localeItems) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "language-option" + (locale.code === active ? " active" : "");
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", locale.code === active ? "true" : "false");
    option.textContent = locale.name;
    option.addEventListener("click", () => {
      setLanguage(locale.code);
      languageMenu.hidden = true;
      languageTrigger.setAttribute("aria-expanded", "false");
      paintLanguageMenu();
    });
    languageMenu.appendChild(option);
  }
}

function closeLanguageMenu() {
  languageMenu.hidden = true;
  languageTrigger.setAttribute("aria-expanded", "false");
}

languageTrigger.addEventListener("click", () => {
  const open = languageMenu.hidden;
  languageMenu.hidden = !open;
  languageTrigger.setAttribute("aria-expanded", open ? "true" : "false");
});
document.addEventListener("pointerdown", (event) => {
  if (!languagePicker.contains(event.target)) closeLanguageMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeLanguageMenu();
});
paintLanguageMenu();
translateStatic();

// Mount only the features that already exist: Home (profiles + device status) and Keyboxes.
const configController = createConfig(document.getElementById("profile-content"), {
  backupMount: document.getElementById("config-backup-slot"),
});
let systemController = null;
const keyboxesController = createKeyboxes(document.getElementById("keyboxes-content"), {
  rkpMount: document.getElementById("rkp-content"),
  onValidityUpdate: (summary) => systemController?.setKeyboxSummary(summary),
});
systemController = createSystem(document.createElement("div"), {
  updateMount: document.getElementById("profile-update-slot"),
  slots: {
    healthMount: document.getElementById("daemon-health-slot"),
    displayMount: document.getElementById("display-slot"),
    harvestMount: document.getElementById("harvest-slot"),
  },
});

function loadAll() {
  configController.load();
  keyboxesController.load();
  systemController.load();
}

loadAll();

// Existing views can request an in-page jump without depending on this composition root.
document.addEventListener("teesim:navigate", (event) => {
  const focusId = event.detail && event.detail.focusId;
  if (focusId) requestAnimationFrame(() => {
    document.getElementById(focusId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

// Repaint dynamic text after a language change while retaining the same one-page layout.
document.addEventListener("teesim:languagechange", () => {
  paintLanguageMenu();
  paintTheme();
  translateStatic();
  loadAll();
  systemController.refreshUpdateView();
});
