import { Mention } from "@tiptap/extension-mention";
import { ReactRenderer } from "@tiptap/react";
import { PluginKey } from "@tiptap/pm/state";
import tippy from "tippy.js";
import "tippy.js/dist/tippy.css";

import type { RegistryItem } from "../types";
import RegistrySuggestionList from "./RegistrySuggestionList";

export const RegistryMention = Mention.extend({
  name: "registryMention",
  selectable: true,

  addAttributes() {
    return {
      ...this.parent?.(),
      kind: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-kind"),
        renderHTML: (attributes) => (attributes.kind ? { "data-kind": attributes.kind } : {})
      }
    };
  }
}).configure({
  HTMLAttributes: {
    class: "registry-mention"
  },

  renderText({ node }) {
    return String(node.attrs.label ?? node.attrs.id ?? "");
  },

  renderHTML({ options, node }) {
    return ["span", options.HTMLAttributes, String(node.attrs.label ?? node.attrs.id ?? "")];
  },

  suggestion: {
    char: "/",
    pluginKey: new PluginKey("registryMention"),
    items: async ({ query }) => {
      const items: RegistryItem[] = (window as any).__labbookRegistryItems ?? [];
      const q = (query ?? "").toLowerCase();

      return items
        .filter((item) => {
          const name = (item.name ?? "").toLowerCase();
          const kind = (item.kind ?? "").toLowerCase();
          return !q || name.includes(q) || kind.includes(q);
        })
        .slice(0, 10);
    },

    command: ({ editor, range, props }) => {
      const item = props as unknown as RegistryItem;
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          {
            type: "registryMention",
            attrs: {
              id: String(item.id),
              label: item.name,
              kind: item.kind,
              mentionSuggestionChar: "/"
            }
          },
          { type: "text", text: " " }
        ])
        .run();
    },

    render: () => {
      let component: ReactRenderer<any> | null = null;
      let popup: any = null;

      return {
        onStart: (props) => {
          component = new ReactRenderer(RegistrySuggestionList, {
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
            theme: "registry",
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
  }
});
