// Collects named checks in the page and publishes them for the Playwright driver.
export interface CheckResult {
  name: string;
  ok: boolean;
  detail?: string;
}

export class Checks {
  readonly results: CheckResult[] = [];

  async run(name: string, body: () => void | Promise<void>): Promise<void> {
    try {
      await body();
      this.results.push({ name, ok: true });
    } catch (error) {
      this.results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
    }
  }
}

export function equal<T>(actual: T, expected: T, label: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, received ${a}`);
}

export function host(id: string): HTMLElement {
  const element = document.createElement("div");
  element.id = id;
  element.className = "fixture-host";
  document.querySelector("#app")!.append(element);
  return element;
}

export function editorCount(parent: HTMLElement): number {
  return parent.querySelectorAll(".cm-editor").length;
}

declare global {
  interface Window {
    __ZE_RESULT__?: { fixture: string; results: CheckResult[] };
    __ZE_KEYBOARD__?: Record<string, { getText(): string; getSelection(): { anchor: number; head: number } }>;
  }
}

export function publish(fixture: string, checks: Checks): void {
  window.__ZE_RESULT__ = { fixture, results: checks.results };
}
