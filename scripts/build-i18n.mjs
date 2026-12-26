#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const srcDir = path.join(repoRoot, "src");
const outDir = repoRoot;
const config = JSON.parse(fs.readFileSync(path.join(srcDir, "i18n-config.json"), "utf8"));

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

const KNOWN_CROSS_HOSTS = new Set([
  "siangchi.com",
  "photooffload.siangchi.com",
  "stashbox.siangchi.com",
  "pocketmoney.siangchi.com",
]);

const allShortLangs = new Set(config.locales.map((l) => l.short));
const knownRoutes = new Set(config.pages.map((p) => p.route));

function escapeAttr(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function pruneOtherLanguages(html, targetShort) {
  let out = "";
  let i = 0;
  let skipDepth = 0;

  while (i < html.length) {
    if (html[i] !== "<") {
      const next = html.indexOf("<", i);
      const end = next === -1 ? html.length : next;
      if (skipDepth === 0) out += html.slice(i, end);
      i = end;
      continue;
    }

    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      const closeIdx = end === -1 ? html.length : end + 3;
      if (skipDepth === 0) out += html.slice(i, closeIdx);
      i = closeIdx;
      continue;
    }

    if (html.startsWith("<!", i)) {
      const end = html.indexOf(">", i + 2);
      const closeIdx = end === -1 ? html.length : end + 1;
      if (skipDepth === 0) out += html.slice(i, closeIdx);
      i = closeIdx;
      continue;
    }

    let j = i + 1;
    let quote = null;
    while (j < html.length) {
      const ch = html[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      j++;
    }
    const tagEnd = j < html.length ? j + 1 : html.length;
    const rawTag = html.slice(i, tagEnd);

    const closingMatch = rawTag.match(/^<\/\s*([a-zA-Z0-9-]+)/);
    if (closingMatch) {
      if (skipDepth > 0) skipDepth--;
      else out += rawTag;
      i = tagEnd;
      continue;
    }

    const openMatch = rawTag.match(/^<\s*([a-zA-Z0-9-]+)/);
    if (!openMatch) {
      if (skipDepth === 0) out += rawTag;
      i = tagEnd;
      continue;
    }

    const tagName = openMatch[1].toLowerCase();
    const isSelfClosing = rawTag.endsWith("/>") || VOID_TAGS.has(tagName);

    if ((tagName === "script" || tagName === "style") && !isSelfClosing) {
      const closeRe = new RegExp(`</${tagName}\\s*>`, "i");
      const rest = html.slice(tagEnd);
      const m = closeRe.exec(rest);
      const blockEnd = m ? tagEnd + m.index + m[0].length : html.length;
      if (skipDepth === 0) out += html.slice(i, blockEnd);
      i = blockEnd;
      continue;
    }

    if (skipDepth > 0) {
      if (!isSelfClosing) skipDepth++;
      i = tagEnd;
      continue;
    }

    let otherLang = false;
    const dataBlockMatch = rawTag.match(/\bdata-lang-block=["']([^"']+)["']/i);
    if (dataBlockMatch && allShortLangs.has(dataBlockMatch[1]) && dataBlockMatch[1] !== targetShort) {
      otherLang = true;
    }
    if (!otherLang) {
      const classMatch = rawTag.match(/\bclass=["']([^"']+)["']/i);
      if (classMatch) {
        for (const cls of classMatch[1].split(/\s+/)) {
          if (cls.startsWith("lang-")) {
            const code = cls.slice(5);
            if (allShortLangs.has(code) && code !== targetShort) {
              otherLang = true;
              break;
            }
          }
        }
      }
    }

    if (otherLang) {
      if (!isSelfClosing) skipDepth = 1;
      i = tagEnd;
      continue;
    }

    out += rawTag;
    i = tagEnd;
  }

  return out;
}

function buildHreflangBlock(route) {
  const lines = config.locales.map(
    (loc) => `<link rel="alternate" hreflang="${loc.hreflang}" href="${config.siteOrigin}/${loc.code}${route}">`
  );
  lines.push(
    `<link rel="alternate" hreflang="x-default" href="${config.siteOrigin}/${config.defaultLocale}${route}">`
  );
  return lines.join("\n    ");
}

function buildRootRedirectScript(route) {
  return `<script>
      (function () {
        var params = new URLSearchParams(window.location.search);
        var q = (params.get("lang") || "").toLowerCase();
        var map = { zh: "zh-hant", "zh-hant": "zh-hant", "zh-tw": "zh-hant", en: "en" };
        var target = map[q] || null;
        if (!target) {
          try {
            var saved = localStorage.getItem("${config.storageKey}") || localStorage.getItem("${config.legacyStorageKey}");
            if (saved && map[saved.toLowerCase()]) target = map[saved.toLowerCase()];
          } catch (_) {}
        }
        if (target) {
          params.delete("lang");
          var qs = params.toString();
          window.location.replace("/" + target + "${route}" + (qs ? "?" + qs : ""));
        }
      })();
    </script>`;
}

function rewriteRelativeAndInternalUrls(html, pageRoute, localeCode) {
  return html.replace(/\b(href|src)="([^"]+)"/g, (full, attr, val) => {
    if (
      val.startsWith("#") ||
      val.startsWith("mailto:") ||
      val.startsWith("tel:") ||
      val.startsWith("javascript:") ||
      val.startsWith("data:")
    ) {
      return full;
    }

    if (val.startsWith("https://") || val.startsWith("http://")) {
      try {
        const u = new URL(val);
        if (KNOWN_CROSS_HOSTS.has(u.hostname)) {
          if (
            u.pathname.startsWith("/assets/") ||
            u.pathname.endsWith(".png") ||
            u.pathname.endsWith(".jpg") ||
            u.pathname.endsWith(".svg") ||
            u.pathname.endsWith(".xml") ||
            u.pathname.endsWith(".txt")
          ) {
            return full;
          }
          const alreadyPrefixed = config.locales.some(
            (l) => u.pathname === `/${l.code}` || u.pathname.startsWith(`/${l.code}/`)
          );
          if (!alreadyPrefixed) {
            u.pathname = `/${localeCode}${u.pathname === "/" ? "/" : u.pathname}`;
          }
          u.searchParams.delete("lang");
          return `${attr}="${u.toString()}"`;
        }
      } catch (_) {}
      return full;
    }

    const resolved = new URL(val, `${config.siteOrigin}${pageRoute}`);
    const p = resolved.pathname;

    if (
      p.startsWith("/assets/") ||
      p === "/favicon.png" ||
      p === "/favicon.svg" ||
      p === "/llms.txt" ||
      p === "/sitemap.xml" ||
      p === "/robots.txt"
    ) {
      return `${attr}="${p}${resolved.search}${resolved.hash}"`;
    }

    const normalizedRoute = p.endsWith("/") ? p : `${p}/`;
    if (knownRoutes.has(normalizedRoute)) {
      resolved.searchParams.delete("lang");
      const qs = resolved.searchParams.toString();
      return `${attr}="/${localeCode}${normalizedRoute}${qs ? `?${qs}` : ""}${resolved.hash}"`;
    }

    return full;
  });
}

function updateJsonLd(html, localeObj) {
  return html.replace(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    (_, rawJson) => {
      const data = JSON.parse(rawJson);
      const localizeUrl = (u) => {
        if (typeof u !== "string") return u;
        try {
          const parsed = new URL(u);
          if (parsed.origin === config.siteOrigin) {
            const p = parsed.pathname;
            if (p.startsWith("/assets/") || p.endsWith(".png") || p.endsWith(".jpg")) return u;
            const normalized = p.endsWith("/") ? p : `${p}/`;
            if (knownRoutes.has(normalized)) {
              return `${config.siteOrigin}/${localeObj.code}${normalized}${parsed.hash}`;
            }
          }
        } catch (_) {}
        return u;
      };

      const walk = (node) => {
        if (Array.isArray(node)) {
          node.forEach(walk);
        } else if (node && typeof node === "object") {
          if (["WebPage", "Article", "HowTo", "FAQPage"].includes(node["@type"])) {
            node.inLanguage = localeObj.htmlLang;
            if (node.url) node.url = localizeUrl(node.url);
          }
          if (node["@type"] === "ListItem" && typeof node.item === "string") {
            node.item = localizeUrl(node.item);
          }
          if (node["@type"] === "SoftwareApplication" && node.url) {
            node.url = localizeUrl(node.url);
          }
          for (const v of Object.values(node)) walk(v);
        }
      };

      walk(data);
      return `<script type="application/ld+json">\n${JSON.stringify(data, null, 2)}\n    </script>`;
    }
  );
}

function replaceMetaTag(html, regex, replacement) {
  if (regex.test(html)) return html.replace(regex, replacement);
  return html.replace("</head>", `    ${replacement}\n  </head>`);
}

function buildPage(page, localeObj, { isLegacyCompat = false } = {}) {
  const customSrc = path.join(srcDir, `pages-${localeObj.code}`, page.file);
  const defaultSrc = path.join(srcDir, "pages", page.file);
  const srcPath = fs.existsSync(customSrc) ? customSrc : defaultSrc;
  let html = fs.readFileSync(srcPath, "utf8");

  html = pruneOtherLanguages(html, localeObj.short);
  html = rewriteRelativeAndInternalUrls(html, page.route, localeObj.code);

  // Remove legacy inline language scripts on guide pages
  html = html.replace(
    /<script>\s*\(function\s*\(\)\s*\{[\s\S]*?pocketmoneyfamily[\s\S]*?\}\)\(\);\s*<\/script>/g,
    ""
  );
  html = html.replace(
    /<script>\s*\(function\s*\(\)\s*\{[\s\S]*?pocketmoney_lang[\s\S]*?\}\)\(\);\s*<\/script>/g,
    ""
  );

  html = html.replace(
    /<button[^>]*id="langToggle"[^>]*>[\s\S]*?<\/button>/g,
    `<a id="langToggle" class="lang-btn" href="/${localeObj.switchTarget}${page.route}" data-lang-link="${localeObj.switchTarget}">${localeObj.switchLabel}</a>`
  );

  html = html.replace(
    /<html[^>]*>/i,
    `<html lang="${localeObj.htmlLang}" data-lang="${localeObj.short}" data-locale="${localeObj.code}">`
  );

  const meta = page.meta[localeObj.code];
  const canonicalUrl = `${config.siteOrigin}/${localeObj.code}${page.route}`;
  const hreflangBlock = buildHreflangBlock(page.route);

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeAttr(meta.title)}</title>`);
  html = replaceMetaTag(
    html,
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${escapeAttr(meta.description)}">`
  );
  html = html.replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*">/g, "");
  html = html.replace(
    /<link rel="canonical" href="[^"]*">/,
    `<link rel="canonical" href="${canonicalUrl}">\n    ${hreflangBlock}`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:title" content="[^"]*">/,
    `<meta property="og:title" content="${escapeAttr(meta.ogTitle)}">`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:description" content="[^"]*">/,
    `<meta property="og:description" content="${escapeAttr(meta.ogDescription)}">`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:url" content="[^"]*">/,
    `<meta property="og:url" content="${canonicalUrl}">`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:locale" content="[^"]*">/,
    `<meta property="og:locale" content="${localeObj.ogLocale}">`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:locale:alternate" content="[^"]*">/,
    `<meta property="og:locale:alternate" content="${localeObj.ogLocaleAlternate}">`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:image" content="[^"]*">/,
    `<meta property="og:image" content="${escapeAttr(meta.ogImage)}">`
  );
  html = replaceMetaTag(
    html,
    /<meta property="og:image:alt" content="[^"]*">/,
    `<meta property="og:image:alt" content="${escapeAttr(meta.ogImageAlt)}">`
  );
  html = replaceMetaTag(
    html,
    /<meta name="twitter:title" content="[^"]*">/,
    `<meta name="twitter:title" content="${escapeAttr(meta.twitterTitle)}">`
  );
  html = replaceMetaTag(
    html,
    /<meta name="twitter:description" content="[^"]*">/,
    `<meta name="twitter:description" content="${escapeAttr(meta.twitterDescription)}">`
  );
  html = replaceMetaTag(
    html,
    /<meta name="twitter:image" content="[^"]*">/,
    `<meta name="twitter:image" content="${escapeAttr(meta.twitterImage)}">`
  );

  html = updateJsonLd(html, localeObj);

  if (isLegacyCompat) {
    html = html.replace("</head>", `    ${buildRootRedirectScript(page.route)}\n  </head>`);
  }
  if (!html.includes("/assets/site.js")) {
    html = html.replace("</body>", `    <script src="/assets/site.js" defer></script>\n  </body>`);
  }

  return html;
}

const generated = [];
const defaultLocaleObj = config.locales.find((l) => l.code === config.defaultLocale);

for (const page of config.pages) {
  for (const loc of config.locales) {
    const html = buildPage(page, loc, { isLegacyCompat: false });
    const targetPath = path.join(outDir, loc.code, page.file);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, html, "utf8");
    generated.push({ file: targetPath, locale: loc, page, html });
  }
  const compatHtml = buildPage(page, defaultLocaleObj, { isLegacyCompat: true });
  const compatPath = path.join(outDir, page.file);
  fs.mkdirSync(path.dirname(compatPath), { recursive: true });
  fs.writeFileSync(compatPath, compatHtml, "utf8");
  generated.push({ file: compatPath, locale: defaultLocaleObj, page, html: compatHtml });
}

const sitemapLines = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
];
for (const page of config.pages) {
  for (const loc of config.locales) {
    sitemapLines.push("  <url>");
    sitemapLines.push(`    <loc>${config.siteOrigin}/${loc.code}${page.route}</loc>`);
    for (const alt of config.locales) {
      sitemapLines.push(
        `    <xhtml:link rel="alternate" hreflang="${alt.hreflang}" href="${config.siteOrigin}/${alt.code}${page.route}" />`
      );
    }
    sitemapLines.push(
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${config.siteOrigin}/${config.defaultLocale}${page.route}" />`
    );
    sitemapLines.push(`    <lastmod>${config.lastmod}</lastmod>`);
    sitemapLines.push(`    <priority>${page.priority}</priority>`);
    sitemapLines.push("  </url>");
  }
}
sitemapLines.push("</urlset>");
fs.writeFileSync(path.join(outDir, "sitemap.xml"), sitemapLines.join("\n") + "\n", "utf8");

for (const entry of generated) {
  const ldMatches = [...entry.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.ok(ldMatches.length >= 1, `Missing JSON-LD in ${entry.file}`);
  for (const m of ldMatches) JSON.parse(m[1]);

  const expectedCanonical = `${config.siteOrigin}/${entry.locale.code}${entry.page.route}`;
  assert.ok(entry.html.includes(`<link rel="canonical" href="${expectedCanonical}">`), `Bad canonical in ${entry.file}`);
  assert.ok(entry.html.includes(`<meta property="og:url" content="${expectedCanonical}">`), `Bad og:url in ${entry.file}`);

  for (const other of config.locales) {
    assert.ok(
      entry.html.includes(`hreflang="${other.hreflang}" href="${config.siteOrigin}/${other.code}${entry.page.route}"`),
      `Missing hreflang ${other.hreflang} in ${entry.file}`
    );
    if (other.short !== entry.locale.short) {
      const bodyOnly = entry.html.split(/<body[^>]*>/i)[1] || entry.html;
      assert.ok(!bodyOnly.includes(`data-lang-block="${other.short}"`), `Leaked data-lang-block="${other.short}" in ${entry.file}`);
      const leakRe = new RegExp(`class="[^"]*\\blang-${other.short}\\b`);
      assert.ok(!leakRe.test(bodyOnly), `Leaked lang-${other.short} in ${entry.file}`);
    }
  }
}

console.log(`Built PocketMoneyFamily i18n: ${generated.length} HTML files + sitemap.xml`);
