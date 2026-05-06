import { Extension, type Editor } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { ReactRenderer } from "@tiptap/react";
import { PluginKey } from "@tiptap/pm/state";
import tippy from "tippy.js";
import "tippy.js/dist/tippy.css";

import type { ReactNode } from "react";
import {
  ArrowLeft,
  FileText,
  Hash,
  Package,
  PlusCircle,
  Table as TableIcon
} from "lucide-react";

import AtCommandSuggestionList from "./AtCommandSuggestionList";
import { buildAtCommandItems, type AtCommandItem } from "./atCommandUtils";
import type { Entry, RegistryItem } from "../types";
import type { RegistryField } from "./registryFields";
import { widgetOptions } from "./widgetOptions";

type CommandRange = { from: number; to: number };

export type AtCommandOptions = {
  onInsertEntry?: (payload: { editor: Editor; range: CommandRange; entry: Entry }) => void;
  onInsertRegistry?: (payload: { editor: Editor; range: CommandRange; registry: RegistryItem }) => void;
  onInsertRegistryField?: (payload: {
    editor: Editor;
    range: CommandRange;
    registry: RegistryItem;
    field: RegistryField;
  }) => void;
  onInsertTable?: (payload: { editor: Editor; range: CommandRange }) => void;
  onInsertWidget?: (payload: { editor: Editor; range: CommandRange; type: string }) => void;
  onOpenNewRegistry?: (payload: { editor: Editor; range: CommandRange }) => void;
};

type MenuItem = AtCommandItem & { icon: ReactNode };

const widgetIconByType = new Map(widgetOptions.map((option) => [option.type, option.icon]));

const iconForItem = (item: AtCommandItem) => {
  if (item.kind === "widget") return widgetIconByType.get(item.widgetType) ?? <Package size={16} />;
  if (item.kind === "entry") return <FileText size={16} />;
  if (item.kind === "registry") return <Package size={16} />;
  if (item.kind === "field") return <Hash size={16} />;
  if (item.kind === "action") {
    switch (item.action) {
      case "table":
        return <TableIcon size={16} />;
      case "new-registry":
        return <PlusCircle size={16} />;
      case "back-root":
      case "back-registry":
        return <ArrowLeft size={16} />;
      default:
        return <Package size={16} />;
    }
  }
  return <Package size={16} />;
};

export const AtCommand = Extension.create<AtCommandOptions>({
  name: "atCommand",

  addOptions() {
    return {
      onInsertEntry: undefined,
      onInsertRegistry: undefined,
      onInsertRegistryField: undefined,
      onInsertTable: undefined,
      onInsertWidget: undefined,
      onOpenNewRegistry: undefined
    };
  },

  addProseMirrorPlugins() {
    const { onInsertEntry, onInsertRegistry, onInsertRegistryField, onInsertTable, onInsertWidget, onOpenNewRegistry } =
      this.options;

    return [
      Suggestion({
        editor: this.editor,
        char: "@",
        allowSpaces: true,
        allowedPrefixes: null,
        startOfLine: false,
        pluginKey: new PluginKey("atCommand"),
        items: ({ query }) => {
          const registryItems: RegistryItem[] = (window as any).__labbookRegistryItems ?? [];
          const entries: Entry[] = (window as any).__labbookEntries ?? [];
          const items = buildAtCommandItems({
            query,
            entries,
            registryItems,
            widgetOptions: onInsertWidget ? widgetOptions : [],
            canCreateRegistry: Boolean(onOpenNewRegistry)
          });
          return items.map((item) => ({ ...item, icon: iconForItem(item) })) as MenuItem[];
        },
        command: ({ editor, range, props }) => {
          const item = props as MenuItem;
          if (item.kind === "widget") {
            onInsertWidget?.({ editor, range, type: item.widgetType });
            return;
          }
          if (item.kind === "action") {
            switch (item.action) {
              case "table":
                onInsertTable?.({ editor, range });
                return;
              case "new-registry":
                onOpenNewRegistry?.({ editor, range });
                return;
              case "back-root":
                editor.chain().focus().deleteRange(range).insertContent("@").run();
                return;
              case "back-registry":
                editor.chain().focus().deleteRange(range).insertContent("@registry:").run();
                return;
              default:
                return;
            }
          }
          if (item.kind === "entry") {
            onInsertEntry?.({ editor, range, entry: item.entry });
            return;
          }
          if (item.kind === "registry") {
            onInsertRegistry?.({ editor, range, registry: item.registry });
            return;
          }
          if (item.kind === "field") {
            onInsertRegistryField?.({ editor, range, registry: item.registry, field: item.field });
          }
        },
        render: () => {
          let component: ReactRenderer<any> | null = null;
          let popup: any = null;

          return {
            onStart: (props) => {
              component = new ReactRenderer(AtCommandSuggestionList, {
                props: {
                  items: props.items,
                  command: props.command
                },
                editor: props.editor
              });

              const getReferenceClientRect = () => props.clientRect?.() ?? new DOMRect();
              popup = tippy(document.body, {
                getReferenceClientRect,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: "manual",
                placement: "bottom-start",
                theme: "slash",
                maxWidth: "none"
              });
            },

            onUpdate: (props) => {
              component?.updateProps({
                items: props.items,
                command: props.command
              });
              popup?.[0]?.setProps({
                getReferenceClientRect: () => props.clientRect?.() ?? new DOMRect()
              });
            },

            onKeyDown: (props) => {
              if (props.event.key === "Escape") {
                popup?.[0]?.hide();
                return true;
              }

              return component?.ref?.onKeyDown(props) ?? false;
            },

            onExit: () => {
              popup?.[0]?.destroy();
              component?.destroy();
              popup = null;
              component = null;
            }
          };
        }
      })
    ];
  }
});
