import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = fs.readFileSync(new URL("../assets/site.js", import.meta.url), "utf8");

function runSiteScript({ search = "", storedLanguage = null } = {}) {
  const listeners = new Map();
  const switchButtons = [
    {
      dataset: { langSwitch: "zh" },
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      addEventListener(event, handler) {
        this[`on${event}`] = handler;
      },
    },
    {
      dataset: { langSwitch: "en" },
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      addEventListener(event, handler) {
        this[`on${event}`] = handler;
      },
    },
  ];
  const crossLinks = [
    {
      attributes: { "data-cross-link": "https://willsbor.github.io/StashBoxSite/", href: "https://willsbor.github.io/StashBoxSite/" },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    },
    {
      attributes: { "data-cross-link": "https://photooffload-mac.web.app/", href: "https://photooffload-mac.web.app/" },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    },
  ];
  const storage = new Map();
  if (storedLanguage !== null) {
    storage.set("pocketmoneyfamily-language", storedLanguage);
  }
  const context = {
    URLSearchParams,
    window: {
      location: { search },
      localStorage: {
        getItem(key) {
          return storage.get(key) ?? null;
        },
        setItem(key, value) {
          storage.set(key, value);
        },
      },
    },
    document: {
      title: "",
      documentElement: {
        dataset: {
          titleZh: "家庭零用錢管家 · Allowance Family",
          titleEn: "Allowance Family — Chores, Allowance & Screen Time",
        },
        lang: "",
      },
      addEventListener(event, handler) {
        listeners.set(event, handler);
      },
      querySelectorAll(selector) {
        if (selector === "[data-lang-switch]") {
          return switchButtons;
        }
        if (selector === "[data-cross-link]") {
          return crossLinks;
        }
        return [];
      },
    },
  };

  vm.runInNewContext(script, context);
  listeners.get("DOMContentLoaded")();

  return {
    document: context.document,
    documentElement: context.document.documentElement,
    switchButtons,
    crossLinks,
    storedLanguage: storage.get("pocketmoneyfamily-language"),
  };
}

test("query string language takes priority over stored language", () => {
  const result = runSiteScript({ search: "?lang=en", storedLanguage: "zh" });

  assert.equal(result.documentElement.dataset.lang, "en");
  assert.equal(result.documentElement.lang, "en");
  assert.equal(result.document.title, "Allowance Family — Chores, Allowance & Screen Time");
  assert.equal(result.storedLanguage, "en");
  assert.equal(result.switchButtons[1].attributes["aria-pressed"], "true");
  assert.equal(result.crossLinks[0].attributes.href, "https://willsbor.github.io/StashBoxSite/?lang=en");
  assert.equal(result.crossLinks[1].attributes.href, "https://photooffload-mac.web.app/?lang=en");
});

test("stored language is used when query string is absent", () => {
  const result = runSiteScript({ storedLanguage: "en" });

  assert.equal(result.documentElement.dataset.lang, "en");
  assert.equal(result.documentElement.lang, "en");
});

test("unsupported query string falls back to stored language", () => {
  const result = runSiteScript({ search: "?lang=ja", storedLanguage: "en" });

  assert.equal(result.documentElement.dataset.lang, "en");
  assert.equal(result.documentElement.lang, "en");
});
