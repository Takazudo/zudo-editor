import { Playground } from "./playground";
import { defineChromeBindings } from "@takazudo/zudo-doc/chrome-bindings";
import type { SidebarsConfig } from "@takazudo/zudo-doc/sidebar-utils";

const sidebarsConfig: SidebarsConfig = {
  "getting-started": { items: [], scopeRoot: "configured" },
  guides: { items: [], scopeRoot: "configured" },
  reference: { items: [], scopeRoot: "configured" },
  recipes: { items: [], scopeRoot: "configured" },
  playground: { items: [], scopeRoot: "configured" },
  changelog: { items: [], scopeRoot: "configured" },
};

export const chromeBindings = defineChromeBindings({ sidebarsConfig, mdxExtras: { Playground } });
