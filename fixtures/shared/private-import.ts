// Negative compile check: the internal adapter is not part of the packed export map.
import { mountView } from "@takazudo/zudo-editor/codemirror";

export const leaked = mountView;
export { mountView as internalView } from "@takazudo/zudo-editor/dist/internal/index.js";
