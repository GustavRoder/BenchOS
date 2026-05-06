import React, { useEffect, useMemo, useState } from "react";
import { BubbleMenu, type Editor } from "@tiptap/react";
import { getWidgetOptionsForKind } from "./widgetOptions";

type SelectedRegistryMention = {
  id: number;
  kind: string;
  name: string;
} | null;

type Props = {
  editor: Editor;
  onInsertWidget: (type: string, registryId: number) => void;
};

export function WidgetBubbleMenu({ editor, onInsertWidget }: Props) {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!editor) return;
    const bump = () => setVersion((v) => v + 1);
    editor.on("selectionUpdate", bump);
    editor.on("transaction", bump);
    return () => {
      editor.off("selectionUpdate", bump);
      editor.off("transaction", bump);
    };
  }, [editor]);

  const selected: SelectedRegistryMention = useMemo(() => {
    const sel = editor.state.selection;
    const node: any = (sel as any).node ?? editor.state.doc.nodeAt(sel.from);
    if (!node || node.type?.name !== "registryMention") return null;

    const idRaw = node.attrs?.id;
    const id = Number(idRaw);
    if (!Number.isFinite(id)) return null;

    const kind = String(node.attrs?.kind ?? "").trim();
    const name = String(node.attrs?.label ?? "").trim();

    return {
      id,
      kind,
      name
    };
  }, [editor, version]);

  const options = useMemo(() => (selected ? getWidgetOptionsForKind(selected.kind) : []), [selected]);

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="widgetBubbleMenu"
      shouldShow={() => {
        if (!editor.isEditable) return false;
        if (!editor.isActive("registryMention")) return false;
        return true;
      }}
      tippyOptions={{ placement: "bottom-start" }}
    >
      <div className="widget-bubble-menu">
        <div className="widget-bubble-header">
          {selected ? `Add widget for ${selected.name}` : "Add widget"}
        </div>
        <div className="widget-bubble-options">
          {selected
            ? options.map((option) => (
                <button
                  type="button"
                  key={option.type}
                  className="widget-bubble-option"
                  onClick={() => onInsertWidget(option.type, selected.id)}
                >
                  {option.icon}
                  <span>{option.label}</span>
                </button>
              ))
            : null}
        </div>
      </div>
    </BubbleMenu>
  );
}
