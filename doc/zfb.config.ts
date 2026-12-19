import { defineConfig } from "@takazudo/zfb/config";
import { zudoDoc } from "@takazudo/zudo-doc/config";

const homeExample = [
  "```js",
  'import { createEditor } from "@takazudo/zudo-editor";',
  'const parent = document.body.appendChild(document.createElement("div"));',
  'const editor = createEditor({ parent, text: "# Draft",',
  '  contentAttributes: { "aria-label": "Draft" } });',
  "```",
].join("\n");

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
      introMarkdown: `Create an editor in a DOM element using the package's main entry point.

${homeExample}`,
    },
    locales: {
      ja: {
        label: "JA",
        dir: "src/content/docs-ja",
        description: "Markdown とプレーンテキストに対応する、型付きのブラウザ用エディターです。キー操作や取り消しを追加し、保存やフォーム送信はアプリ側で管理できます。",
        introMarkdown: `パッケージのメインエントリーを使って、DOM 要素にエディターを配置します。

${homeExample}`,
      },
    },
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
      en: { "nav.playground": "Playground", "nav.recipes": "Recipes" },
      ja: {
        "nav.gettingStarted": "はじめに",
        "nav.guides": "使い方",
        "nav.reference": "API リファレンス",
        "nav.recipes": "実装例",
        "nav.playground": "プレイグラウンド",
      },
    },
    headerNav: [
      { label: "Getting Started", labelKey: "nav.gettingStarted", path: "/docs/getting-started", categoryMatch: "getting-started" },
      { label: "Guides", labelKey: "nav.guides", path: "/docs/guides", categoryMatch: "guides" },
      { label: "Reference", labelKey: "nav.reference", path: "/docs/reference", categoryMatch: "reference" },
      { label: "Recipes", labelKey: "nav.recipes", path: "/docs/recipes", categoryMatch: "recipes" },
      { label: "Playground", labelKey: "nav.playground", path: "/docs/playground", categoryMatch: "playground" },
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
