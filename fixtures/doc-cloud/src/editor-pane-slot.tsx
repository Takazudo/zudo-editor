// Doc Cloud-shaped page-body editor slot. The page id is the editor identity: a new
// page mounts a new editor, so history and callbacks never cross documents. Body
// hydration and server refreshes are external updates and never trigger autosave.
import { createEditor, type Editor } from "@takazudo/zudo-editor";
import { useEffect, useRef } from "preact/hooks";

export interface EditorPaneSlotProps {
  pageId: string;
  body: string;
  readOnly?: boolean;
  onAutosave: (pageId: string, body: string) => void;
}

/** Fixture-only registry so the checks can reach the mounted editor for a page. */
export const mountedEditors = new Map<string, Editor>();

export function EditorPaneSlot({ pageId, body, readOnly = false, onAutosave }: EditorPaneSlotProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const autosaveRef = useRef(onAutosave);
  autosaveRef.current = onAutosave;
  const bodyRef = useRef(body);
  bodyRef.current = body;

  useEffect(() => {
    const editor = createEditor({
      parent: hostRef.current!,
      readOnly: true,
      onChange: (text) => autosaveRef.current(pageId, text),
    });
    editor.applyExternal(bodyRef.current);
    editorRef.current = editor;
    mountedEditors.set(pageId, editor);
    return () => {
      mountedEditors.delete(pageId);
      editorRef.current = null;
      editor.destroy();
    };
  }, [pageId]);

  useEffect(() => {
    editorRef.current?.applyExternal(body);
  }, [body]);

  useEffect(() => {
    editorRef.current?.configure({ readOnly });
  }, [readOnly, pageId]);

  return <div class="editor-pane" data-page-id={pageId} ref={hostRef} />;
}
