import { defineConfig } from "@takazudo/zfb/config";
import { zudoDoc } from "@takazudo/zudo-doc/config";

export default defineConfig(
  zudoDoc({
    siteName: "zudo-editor",
    siteDescription: "A typed DOM editor for Markdown and plain text. Add keyboard editing and undo to a browser app while keeping control of storage and form submission.",
    siteUrl: "https://zudo-editor.zudolab.dev",
    base: "/",
    githubUrl: "https://github.com/Takazudo/zudo-editor",
    logo: "/img/logo.svg",
    headerBrand: { icon: "/img/brand/zudo-editor-symbol.svg" },
    favicon: {
      svg: "/favicon.svg", ico: "/favicon.ico",
      png16: "/favicon-16x16.png", png32: "/favicon-32x32.png",
    },
    metaTags: {
      description: true, keywords: "Markdown, plain text, TypeScript, CodeMirror",
      ogImage: "/img/social-card.png", ogSiteName: true,
      twitterCard: "summary_large_image",
    },
    home: {
      wide: true,
      introMarkdown: [
        "Markdown とプレーンテキストに対応したブラウザ用エディターです。保存やフォーム送信はアプリ側で管理します。",
        "",
        "```js",
        'import { createEditor } from "@takazudo/zudo-editor";',
        'const parent = document.body.appendChild(document.createElement("div"));',
        'const editor = createEditor({ parent, text: "# Draft",',
        '  contentAttributes: { "aria-label": "Draft" } });',
        "```",
      ].join("\n"),
    },
    locales: { ja: { label: "JA", dir: "src/content/docs-ja" } },
    llmsTxt: true,
    cjkFriendly: true,
    sidebarResizer: true,
    sidebarToggle: true,
    tocToggle: true,
    dynamicPageTransition: true,
    footer: { links: [], copyright: "Copyright © 2026 Takeshi Takatsudo. Built with zudo-doc." },
    chromeBindingsModule: "./src/chrome-bindings.ts",
    siteTreeNavSecondary: ["changelog"],
    translations: {
      en: { "nav.recipes": "Recipes" },
      ja: {
        "nav.gettingStarted": "はじめに",
        "nav.guides": "使い方",
        "nav.reference": "API リファレンス",
        "nav.recipes": "実装例",
      },
    },
    headerNav: [
      { label: "Getting Started", labelKey: "nav.gettingStarted", path: "/docs/getting-started", categoryMatch: "getting-started" },
      { label: "Guides", labelKey: "nav.guides", path: "/docs/guides", categoryMatch: "guides" },
      { label: "Reference", labelKey: "nav.reference", path: "/docs/reference", categoryMatch: "reference" },
      { label: "Recipes", labelKey: "nav.recipes", path: "/docs/recipes", categoryMatch: "recipes" },
      { label: "Changelog", path: "/docs/changelog", categoryMatch: "changelog" },
    ],
    headerRightItems: [
      { type: "component", component: "github-link" },
      { type: "component", component: "theme-toggle" },
      { type: "component", component: "search" },
      { type: "component", component: "language-switcher" },
    ],
    adapter: "@takazudo/zfb-adapter-cloudflare",
  }),
);
