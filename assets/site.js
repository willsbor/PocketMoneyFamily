(function () {
  var locale = document.documentElement.dataset.locale || "en";
  var storageKey = "pocketmoneyfamily_locale";
  var utmStorageKey = "siangchi_utm";
  var utmKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  var shortToLocale = { zh: "zh-hant", "zh-hant": "zh-hant", en: "en" };

  try {
    window.localStorage.setItem(storageKey, locale);
  } catch (_) {}

  function readUtms() {
    var params = new URLSearchParams(window.location.search || "");
    var collected = {};
    var hasIncoming = false;
    utmKeys.forEach(function (k) {
      var v = params.get(k);
      if (v) {
        collected[k] = v;
        hasIncoming = true;
      }
    });
    if (hasIncoming) {
      try {
        window.sessionStorage.setItem(utmStorageKey, JSON.stringify(collected));
      } catch (_) {}
      return collected;
    }
    try {
      var cached = window.sessionStorage.getItem(utmStorageKey);
      if (cached) return JSON.parse(cached);
    } catch (_) {}
    return {};
  }

  function buildUtmQuery(utms) {
    var qs = new URLSearchParams();
    utmKeys.forEach(function (k) {
      if (utms[k]) qs.set(k, utms[k]);
    });
    return qs.toString();
  }

  function currentRouteWithoutLocale() {
    var p = (window.location && window.location.pathname) || "/";
    var stripped = p.replace(/^\/(zh-hant|en)(?=\/|$)/, "");
    if (!stripped) return "/";
    return stripped.startsWith("/") ? stripped : "/" + stripped;
  }

  document.addEventListener("DOMContentLoaded", function () {
    var utms = readUtms();
    var qs = buildUtmQuery(utms);

    if (qs) {
      document.querySelectorAll("[data-cross-link], [data-lang-link]").forEach(function (link) {
        var href = link.getAttribute("href");
        if (!href) return;
        var sep = href.indexOf("?") === -1 ? "?" : "&";
        link.setAttribute("href", href + sep + qs);
      });
    }

    if (utms.utm_source) {
      var ctParts = ["social", utms.utm_source];
      if (utms.utm_campaign) ctParts.push(utms.utm_campaign);
      var ctValue = ctParts.join("_").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
      document.querySelectorAll('a[href*="apps.apple.com"]').forEach(function (link) {
        try {
          var url = new URL(link.getAttribute("href"));
          if (url.searchParams.has("pt") && !url.searchParams.has("ct")) {
            url.searchParams.set("ct", ctValue);
            link.setAttribute("href", url.toString());
          }
        } catch (_) {}
      });
    }

    document.querySelectorAll("[data-lang-link]").forEach(function (link) {
      link.addEventListener("click", function () {
        var target = link.getAttribute("data-lang-link");
        if (target) {
          try {
            window.localStorage.setItem(storageKey, target);
          } catch (_) {}
        }
      });
    });

    document.querySelectorAll("[data-lang-switch]").forEach(function (button) {
      var targetLocale = shortToLocale[button.dataset.langSwitch] || "en";
      button.setAttribute("aria-pressed", String(targetLocale === locale));
      button.addEventListener("click", function () {
        if (targetLocale === locale) return;
        try {
          window.localStorage.setItem(storageKey, targetLocale);
        } catch (_) {}
        var nextUrl = "/" + targetLocale + currentRouteWithoutLocale() + (qs ? "?" + qs : "");
        window.location.href = nextUrl;
      });
    });
  });
})();
