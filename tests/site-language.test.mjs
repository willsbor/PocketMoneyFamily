import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = fs.readFileSync(new URL("../assets/site.js", import.meta.url), "utf8");

function runSiteScript({ locale = "en", pathname = "/en/support/", search = "" } = {}) {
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
      attributes: { href: `https://stashbox.siangchi.com/${locale}/` },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    },
  ];
  const appStoreLinks = [
    {
      attributes: { href: "https://apps.apple.com/app/id6783416910?pt=123456&mt=8" },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    },
  ];
  const storage = new Map();
  const session = new Map();
  const locationObj = { pathname, search, href: `https://pocketmoney.siangchi.com${pathname}${search}` };

  const context = {
    URL,
    URLSearchParams,
    window: {
      location: locationObj,
      localStorage: {
        getItem: (k) => storage.get(k) ?? null,
        setItem: (k, v) => storage.set(k, v),
      },
      sessionStorage: {
        getItem: (k) => session.get(k) ?? null,
        setItem: (k, v) => session.set(k, v),
      },
    },
    document: {
      documentElement: {
        dataset: { locale },
      },
      addEventListener(event, handler) {
        listeners.set(event, handler);
      },
      querySelectorAll(selector) {
        if (selector === "[data-lang-switch]") return switchButtons;
        if (selector === "[data-cross-link], [data-lang-link]") return crossLinks;
        if (selector === 'a[href*="apps.apple.com"]') return appStoreLinks;
        return [];
      },
    },
  };

  vm.runInNewContext(script, context);
  listeners.get("DOMContentLoaded")();

  return {
    switchButtons,
    crossLinks,
    appStoreLinks,
    location: locationObj,
    storedLocale: storage.get("pocketmoneyfamily_locale"),
  };
}

test("marks active language switch button and navigates to alternate locale path while preserving UTMs", () => {
  const result = runSiteScript({
    locale: "en",
    pathname: "/en/support/",
    search: "?utm_source=x&utm_campaign=launch",
  });

  assert.equal(result.storedLocale, "en");
  assert.equal(result.switchButtons[0].attributes["aria-pressed"], "false");
  assert.equal(result.switchButtons[1].attributes["aria-pressed"], "true");
  assert.equal(
    result.crossLinks[0].attributes.href,
    "https://stashbox.siangchi.com/en/?utm_source=x&utm_campaign=launch"
  );

  result.switchButtons[0].onclick();
  assert.equal(result.location.href, "/zh-hant/support/?utm_source=x&utm_campaign=launch");
});

test("appends App Store campaign token (ct) from UTM source when pt parameter is present", () => {
  const result = runSiteScript({
    locale: "zh-hant",
    pathname: "/zh-hant/",
    search: "?utm_source=threads&utm_campaign=pocketmoney",
  });

  assert.equal(
    result.appStoreLinks[0].attributes.href,
    "https://apps.apple.com/app/id6783416910?pt=123456&mt=8&ct=social_threads_pocketmoney"
  );
});
