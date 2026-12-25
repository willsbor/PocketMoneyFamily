(function () {
  const storageKey = "pocketmoneyfamily-language";
  const supported = new Set(["zh", "en"]);

  function getPreferredLanguage() {
    const queryLang = new URLSearchParams(window.location.search).get("lang");
    if (supported.has(queryLang)) return queryLang;

    try {
      const saved = window.localStorage.getItem(storageKey);
      if (supported.has(saved)) return saved;
    } catch (_) {
      // Ignore storage access issues.
    }
    return "zh";
  }

  function updateButtons(lang) {
    document.querySelectorAll("[data-lang-switch]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.langSwitch === lang));
    });
  }

  function syncCrossLinks(lang) {
    document.querySelectorAll("[data-cross-link]").forEach((link) => {
      const base = link.getAttribute("data-cross-link");
      if (base) {
        link.setAttribute("href", base + "?lang=" + lang);
      }
    });
  }

  function applyLanguage(lang) {
    const nextLang = supported.has(lang) ? lang : "zh";
    document.documentElement.dataset.lang = nextLang;
    document.documentElement.lang = nextLang === "en" ? "en" : "zh-Hant";
    const titleAttr = nextLang === "en" ? "titleEn" : "titleZh";
    if (document.documentElement.dataset[titleAttr]) {
      document.title = document.documentElement.dataset[titleAttr];
    }
    updateButtons(nextLang);
    syncCrossLinks(nextLang);
    try {
      window.localStorage.setItem(storageKey, nextLang);
    } catch (_) {
      // Ignore storage access issues.
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const initialLang = getPreferredLanguage();
    applyLanguage(initialLang);

    document.querySelectorAll("[data-lang-switch]").forEach((button) => {
      button.addEventListener("click", () => applyLanguage(button.dataset.langSwitch));
    });
  });
})();
