"use client";
import { getScope } from "@takazudo/zfb/zudo-react";

export function ActivatePlayground() {
  const scope = getScope();
  scope.onActivate(() => {
    const root = document.querySelector<HTMLElement>(".playground")!;
    const status = root.querySelector<HTMLElement>('[role="status"]')!;
    const ja = document.documentElement.lang === "ja";
    const controller = new AbortController();
    status.textContent = ja ? "読み込み中…" : "Loading…";
    import("./workbench").then(({ mount }) => {
      if (!controller.signal.aborted) mount(root, ja, controller.signal);
    }).catch(() => {
      status.textContent = ja ? "読み込めません。再読み込みしてください。" : "Load failed. Reload to retry.";
    });
    return () => controller.abort();
  });
  return null;
}
