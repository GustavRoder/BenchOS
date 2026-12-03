import { AtCommand } from "./AtCommand";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps, useEditor } from "@tiptap/react";
import { LabbookWidgetExtension, WidgetRegistryPrefill } from "./LabbookWidgetExtension";
import StarterKit from "@tiptap/starter-kit";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import TextStyle from "@tiptap/extension-text-style";
import Underline from "@tiptap/extension-underline";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TiptapTableHeader from "@tiptap/extension-table-header";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent
} from "react";
import { Entry, RegistryItem, Widget } from "../types";
import { Extension, findParentNodeClosestToPos, mergeAttributes, Node } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { getApiBaseUrl, toApiUrl, uploadImage } from "../api";
import { encodeWidget, decodeWidget, nextWidgetId } from "../widgets";
import { buildWidgetForInsert } from "./widgetFactory";
import { planWidgetInsert } from "./widgetInsertPlanner";
import { autoWireWidget } from "./widgetAutoWire";
import WidgetRegistryModal from "./WidgetRegistryModal";
import { normalizeWidgetType } from "../widgetTypes";
import { normalizeNotebookImageSrcForRender, normalizeNotebookImageSrcForStorage } from "../utils/notebookImageSrc";
import { convertHeicFileToPngFile } from "../utils/heicImage";
import { getRegistryFieldValue } from "./registryFields";
import {
  NOTEBOOK_DIVIDER_VARIANTS,
  normalizeNotebookDividerVariant,
  type NotebookDividerVariant
} from "../features/notebook/notebookDividerPreferences";
import {
  Bold,
  Check,
  Highlighter,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Code2,
  Link as LinkIcon,
  Table as TableIcon,
  TableColumnsSplit,
  TableRowsSplit,
  Image as ImageIcon,
  Minus,
  Plus,
  Sigma,
  RotateCcw,
  Trash2,
  Columns2,
  Rows2,
  Undo2,
  Redo2
} from "lucide-react";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontFamily: {
      setFontFamily: (fontFamily: string) => ReturnType;
      unsetFontFamily: () => ReturnType;
    };
  }
}

function collectWidgetsFromEditor(editor?: any): Widget[] {
  if (!editor) return [];
  const widgets: Widget[] = [];
  editor.state.doc.descendants((node: any, pos: number) => {
    if (node.type?.name !== "labbookWidget") return true;
    const encoded = node.attrs?.widgetJson as string | null;
    const decoded = encoded ? decodeWidget(encoded) : null;
    if (!decoded) return true;
    const widgetId = Number(node.attrs?.widgetId ?? decoded.id ?? pos);
    if (!Number.isFinite(widgetId)) return true;
    widgets.push({ ...decoded, id: widgetId });
    return true;
  });
  return widgets;
}

const DEFAULT_TEXT_COLOR = "#1f2937";
const DEFAULT_EDITOR_IMAGE_WIDTH = 640;
const MAX_EDITOR_IMAGE_WIDTH = 720;
const MIN_EDITOR_IMAGE_WIDTH = 180;
const DEFAULT_HIGHLIGHT_COLOR = "#fef08a";
const DEFAULT_CELL_BACKGROUND_COLOR = "#ffffff";
const DEFAULT_FONT_FAMILY = "default";
const DARK_TEXT_ON_HIGHLIGHT = "#111827";
const LIGHT_TEXT_ON_HIGHLIGHT = "#f9fafb";
const FONT_FAMILY_OPTIONS = [
  {
    value: DEFAULT_FONT_FAMILY,
    label: "Segoe UI",
    cssValue: ""
  },
  {
    value: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", sans-serif',
    label: "System UI",
    cssValue: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", sans-serif'
  },
  {
    value: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    label: "Arial",
    cssValue: 'Arial, "Helvetica Neue", Helvetica, sans-serif'
  },
  {
    value: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    label: "Helvetica",
    cssValue: '"Helvetica Neue", Helvetica, Arial, sans-serif'
  },
  {
    value: '"Aptos", Aptos, Calibri, "Segoe UI", sans-serif',
    label: "Aptos",
    cssValue: '"Aptos", Aptos, Calibri, "Segoe UI", sans-serif'
  },
  {
    value: '"Comic Sans MS", "Comic Sans", cursive',
    label: "Comic Sans",
    cssValue: '"Comic Sans MS", "Comic Sans", cursive'
  },
  {
    value: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
    label: "System Serif",
    cssValue: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif'
  },
  {
    value: 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    label: "System Mono",
    cssValue: 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace'
  },
  {
    value: '"Times New Roman", Times, serif',
    label: "Times New Roman",
    cssValue: '"Times New Roman", Times, serif'
  },
  {
    value: 'Georgia, "Times New Roman", serif',
    label: "Georgia",
    cssValue: 'Georgia, "Times New Roman", serif'
  },
  {
    value: '"Trebuchet MS", "Lucida Sans Unicode", "Lucida Grande", "Lucida Sans", Arial, sans-serif',
    label: "Trebuchet MS",
    cssValue: '"Trebuchet MS", "Lucida Sans Unicode", "Lucida Grande", "Lucida Sans", Arial, sans-serif'
  },
  {
    value: 'Tahoma, Verdana, Segoe, sans-serif',
    label: "Tahoma",
    cssValue: 'Tahoma, Verdana, Segoe, sans-serif'
  },
  {
    value: "Verdana, Geneva, sans-serif",
    label: "Verdana",
    cssValue: "Verdana, Geneva, sans-serif"
  },
  {
    value: '"Courier New", Courier, monospace',
    label: "Courier New",
    cssValue: '"Courier New", Courier, monospace'
  }
] as const;
const TEXT_COLOR_PRESETS = [
  "#111827",
  "#374151",
  "#6b7280",
  "#b91c1c",
  "#c2410c",
  "#a16207",
  "#15803d",
  "#0f766e",
  "#1d4ed8",
  "#6d28d9",
  "#be185d",
  "#0f172a",
  "#7c2d12",
  "#166534",
  "#0369a1"
];
const HIGHLIGHT_COLOR_PRESETS = [
  "#fef08a",
  "#fed7aa",
  "#fecaca",
  "#fde68a",
  "#bbf7d0",
  "#a7f3d0",
  "#bfdbfe",
  "#c7d2fe",
  "#fbcfe8",
  "#e5e7eb",
  "#f5d0fe",
  "#ddd6fe",
  "#fecdd3",
  "#d9f99d",
  "#bae6fd"
];
const CELL_BACKGROUND_PRESETS = [
  "#e5e7eb",
  ...HIGHLIGHT_COLOR_PRESETS
];

function normalizeToolbarColor(value: unknown, fallback: string) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function normalizeCssColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  const hexMatch = normalized.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3) {
      return `#${hex
        .split("")
        .map((part) => `${part}${part}`)
        .join("")}`;
    }
    return `#${hex}`;
  }
  const rgbMatch = normalized.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/
  );
  if (!rgbMatch) return null;
  const [red, green, blue] = rgbMatch.slice(1, 4).map((part) => Number.parseInt(part, 10));
  if ([red, green, blue].some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return null;
  }
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

function normalizeToolbarFontFamily(value: unknown) {
  if (typeof value !== "string") return DEFAULT_FONT_FAMILY;
  const normalized = value.trim().replace(/\s*,\s*/g, ", ");
  if (!normalized) return DEFAULT_FONT_FAMILY;
  return FONT_FAMILY_OPTIONS.some((option) => option.value === normalized) ? normalized : DEFAULT_FONT_FAMILY;
}

function getHighlightTextColor(backgroundColor: string) {
  const normalized = normalizeToolbarColor(backgroundColor, DEFAULT_HIGHLIGHT_COLOR);
  const red = Number.parseInt(normalized.slice(1, 3), 16);
  const green = Number.parseInt(normalized.slice(3, 5), 16);
  const blue = Number.parseInt(normalized.slice(5, 7), 16);
  const perceivedBrightness = (red * 299 + green * 587 + blue * 114) / 1000;
  return perceivedBrightness >= 160 ? DARK_TEXT_ON_HIGHLIGHT : LIGHT_TEXT_ON_HIGHLIGHT;
}

function clampImageWidth(value: number) {
  return Math.min(Math.max(Math.round(value), MIN_EDITOR_IMAGE_WIDTH), 4096);
}

function clampImageHeight(value: number) {
  return Math.min(Math.max(Math.round(value), 1), 4096);
}

function normalizeImageAlign(value: unknown): "left" | "center" | "right" {
  return value === "left" || value === "center" || value === "right" ? value : "center";
}

function parseImagePositionValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== "string") return null;
  const parsed = Number.parseFloat(value.trim());
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

function parseImageDimensionValue(value: unknown): number | null {
  return parseImageDimensionValueWithClamp(value, clampImageWidth);
}

function parseImageHeightValue(value: unknown): number | null {
  return parseImageDimensionValueWithClamp(value, clampImageHeight);
}

function parseImageDimensionValueWithClamp(value: unknown, clamp: (value: number) => number): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return clamp(value);
  }
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const match = normalized.match(/^(\d+(?:\.\d+)?)(px)?$/i);
  if (!match) return null;
  const parsed = Number.parseFloat(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return clamp(parsed);
}

function extractImageWidthFromElement(element: HTMLElement) {
  const directWidth =
    element.getAttribute("data-width") ??
    element.getAttribute("width") ??
    element.style.width ??
    null;
  return parseImageDimensionValue(directWidth);
}

function extractImageHeightFromElement(element: HTMLElement) {
  const directHeight =
    element.getAttribute("data-height") ??
    element.getAttribute("height") ??
    element.style.height ??
    null;
  return parseImageHeightValue(directHeight);
}

function selectEditorNode(editor: any, getPos: (() => number) | boolean) {
  if (typeof getPos !== "function") return;
  const pos = getPos();
  const selection = NodeSelection.create(editor.state.doc, pos);
  editor.view.dispatch(editor.state.tr.setSelection(selection));
  editor.view.focus();
}

function updateEditorNodeAttributes(editor: any, getPos: (() => number) | boolean, attrs: Record<string, unknown>) {
  if (typeof getPos !== "function") return false;
  const pos = getPos();
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return false;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
  return true;
}

function restoreFloatingImageWrap(editorElement: HTMLElement) {
  editorElement.querySelectorAll<HTMLElement>("[data-floating-wrap-managed='true']").forEach((element) => {
    const originalPaddingLeft = element.dataset.floatingWrapPaddingLeft;
    const originalPaddingRight = element.dataset.floatingWrapPaddingRight;
    const originalBoxSizing = element.dataset.floatingWrapBoxSizing;
    if (originalPaddingLeft == null) {
      element.style.removeProperty("padding-left");
    } else {
      element.style.paddingLeft = originalPaddingLeft;
    }
    if (originalPaddingRight == null) {
      element.style.removeProperty("padding-right");
    } else {
      element.style.paddingRight = originalPaddingRight;
    }
    if (originalBoxSizing == null) {
      element.style.removeProperty("box-sizing");
    } else {
      element.style.boxSizing = originalBoxSizing;
    }
    delete element.dataset.floatingWrapManaged;
    delete element.dataset.floatingWrapPaddingLeft;
    delete element.dataset.floatingWrapPaddingRight;
    delete element.dataset.floatingWrapBoxSizing;
  });
}

function saveFloatingWrapOriginals(element: HTMLElement) {
  if (element.dataset.floatingWrapManaged === "true") return;
  element.dataset.floatingWrapManaged = "true";
  if (element.style.paddingLeft) element.dataset.floatingWrapPaddingLeft = element.style.paddingLeft;
  if (element.style.paddingRight) element.dataset.floatingWrapPaddingRight = element.style.paddingRight;
  if (element.style.boxSizing) element.dataset.floatingWrapBoxSizing = element.style.boxSizing;
}

function applyFloatingImageWrap(editorElement: HTMLElement) {
  restoreFloatingImageWrap(editorElement);
  const editorRect = editorElement.getBoundingClientRect();
  const floatingImages = Array.from(editorElement.querySelectorAll<HTMLElement>(".editor-image-node[data-x][data-y]"));
  if (floatingImages.length === 0) return;
  const textBlocks = Array.from(
    editorElement.querySelectorAll<HTMLElement>(
      "p, li, h1, h2, h3, h4, h5, h6, blockquote"
    )
  ).filter((element) => !element.closest(".editor-image-node") && !element.closest(".labbook-widget") && !element.closest("table"));
  const gap = 18;
  const minReadableWidth = 180;

  textBlocks.forEach((block) => {
    const blockRect = block.getBoundingClientRect();
    const blockBox = {
      left: blockRect.left - editorRect.left,
      right: blockRect.right - editorRect.left,
      top: blockRect.top - editorRect.top,
      bottom: blockRect.bottom - editorRect.top,
      width: blockRect.width
    };
    let leftInset = 0;
    let rightInset = 0;

    floatingImages.forEach((image) => {
      const imageRect = image.getBoundingClientRect();
      const imageBox = {
        left: imageRect.left - editorRect.left,
        right: imageRect.right - editorRect.left,
        top: imageRect.top - editorRect.top,
        bottom: imageRect.bottom - editorRect.top
      };
      const overlapsVertically = imageBox.bottom > blockBox.top && imageBox.top < blockBox.bottom;
      const overlapsHorizontally = imageBox.right > blockBox.left && imageBox.left < blockBox.right;
      if (!overlapsVertically || !overlapsHorizontally) return;

      const leftSpace = Math.max(0, imageBox.left - blockBox.left);
      const rightSpace = Math.max(0, blockBox.right - imageBox.right);
      if (rightSpace >= leftSpace) {
        leftInset = Math.max(leftInset, Math.min(blockBox.width - minReadableWidth, imageBox.right - blockBox.left + gap));
      } else {
        rightInset = Math.max(rightInset, Math.min(blockBox.width - minReadableWidth, blockBox.right - imageBox.left + gap));
      }
    });

    if (leftInset <= 0 && rightInset <= 0) return;
    saveFloatingWrapOriginals(block);
    block.style.boxSizing = "border-box";
    if (leftInset > 0) block.style.paddingLeft = `${Math.max(0, Math.round(leftInset))}px`;
    if (rightInset > 0) block.style.paddingRight = `${Math.max(0, Math.round(rightInset))}px`;
  });
}

function createNotebookDividerId() {
  return `section-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}

function createNotebookDividerTimestamp(now = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(now);
}

function getNotebookDividerAttribute(attributes: Record<string, unknown>, key: string) {
  const direct = attributes[key];
  if (typeof direct === "string") return direct;
  const dataKey = `data-${key.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`)}`;
  const dataValue = attributes[dataKey];
  return typeof dataValue === "string" ? dataValue : "";
}

const NOTEBOOK_DIVIDER_ICONS: Record<NotebookDividerVariant, typeof Minus> = {
  capsule: Minus,
  marginLabel: Heading3,
  hairline: Quote,
  stamp: Check,
  bracket: Code2,
  tab: TableIcon,
  timeline: RotateCcw,
  foldMarker: UnderlineIcon,
  protocolStep: ListOrdered
};

type ImageResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
const IMAGE_RESIZE_CORNERS: ImageResizeCorner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

function ResizableImageView({ node, editor, getPos, updateAttributes, selected }: NodeViewProps) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const wrapperRef = useRef<HTMLElement | null>(null);
  const captionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [naturalWidth, setNaturalWidth] = useState<number | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const storedWidth = parseImageDimensionValue(node.attrs.width);
  const storedHeight = parseImageHeightValue(node.attrs.height);
  const caption = typeof node.attrs.caption === "string" ? node.attrs.caption : "";
  const [captionDraft, setCaptionDraft] = useState(caption);
  const [captionEditing, setCaptionEditing] = useState(false);
  const align = normalizeImageAlign(node.attrs.align);
  const storedX = parseImagePositionValue(node.attrs.x);
  const storedY = parseImagePositionValue(node.attrs.y);
  const isFloating = storedX != null && storedY != null;

  const defaultWidth = useMemo(() => {
    if (storedWidth != null) return storedWidth;
    if (naturalWidth != null) {
      return Math.min(naturalWidth, MAX_EDITOR_IMAGE_WIDTH);
    }
    return DEFAULT_EDITOR_IMAGE_WIDTH;
  }, [naturalWidth, storedWidth]);

  const getCurrentCaption = useCallback(() => {
    return (captionInputRef.current?.value ?? caption).trim();
  }, [caption]);

  useEffect(() => {
    if (!captionEditing) {
      setCaptionDraft(caption);
    }
  }, [caption, captionEditing]);

  useEffect(() => {
    const input = captionInputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.max(24, input.scrollHeight)}px`;
  }, [captionDraft, captionEditing]);

  const startCaptionEditing = useCallback(() => {
    if (!editor.isEditable) return;
    setCaptionDraft(caption);
    setCaptionEditing(true);
    requestAnimationFrame(() => {
      captionInputRef.current?.focus();
      captionInputRef.current?.select();
    });
  }, [caption, editor.isEditable]);

  const handleResizeStart = useCallback(
    (event: MouseEvent | ReactMouseEvent<HTMLElement>, corner: ImageResizeCorner) => {
      if (!editor.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      selectEditorNode(editor, getPos);
      const imageElement = imageRef.current;
      if (!imageElement) return;
      const startRect = imageElement.getBoundingClientRect();
      const startWidth = startRect.width || defaultWidth;
      const startHeight = startRect.height || storedHeight || 0;
      const wrapper = wrapperRef.current;
      const editorElement = editor.view.dom as HTMLElement;
      const maxWidth = Math.max(MIN_EDITOR_IMAGE_WIDTH, editorElement.clientWidth - 24);
      const startX = event.clientX;
      const startY = event.clientY;
      const cornerDirection = corner === "top-left" || corner === "bottom-left" ? -1 : 1;
      const resizeFromTop = corner === "top-left" || corner === "top-right";
      const resizeFromLeft = corner === "top-left" || corner === "bottom-left";
      let latestWidth = startWidth;
      let latestHeight = startHeight;
      let latestX = storedX ?? 0;
      let latestY = storedY ?? 0;
      setIsResizing(true);
      const handleMouseMove = (moveEvent: MouseEvent) => {
        moveEvent.preventDefault();
        moveEvent.stopPropagation();
        const horizontalDelta = (moveEvent.clientX - startX) * cornerDirection;
        const aspectRatio = startWidth > 0 && startHeight > 0 ? startHeight / startWidth : 0;
        const verticalDelta =
          aspectRatio > 0
            ? ((moveEvent.clientY - startY) * (resizeFromTop ? -1 : 1)) / aspectRatio
            : 0;
        const delta = Math.abs(verticalDelta) > Math.abs(horizontalDelta) ? verticalDelta : horizontalDelta;
        const nextWidth = Math.min(Math.max(startWidth + delta, MIN_EDITOR_IMAGE_WIDTH), maxWidth);
        latestWidth = clampImageWidth(nextWidth);
        latestHeight = startHeight > 0 ? clampImageHeight((latestWidth / startWidth) * startHeight) : latestHeight;
        if (wrapper) {
          wrapper.style.width = `${latestWidth}px`;
        }
        if (latestHeight > 0) {
          imageElement.style.height = `${latestHeight}px`;
        }
        if (isFloating) {
          const maxX = Math.max(0, editorElement.clientWidth - latestWidth);
          latestX = resizeFromLeft ? Math.max(0, Math.min(maxX, (storedX ?? 0) + startWidth - latestWidth)) : Math.max(0, Math.min(storedX ?? 0, maxX));
          latestY = resizeFromTop ? Math.max(0, (storedY ?? 0) + startHeight - latestHeight) : Math.max(0, storedY ?? 0);
          if (wrapper) {
            wrapper.style.left = `${latestX}px`;
            wrapper.style.top = `${latestY}px`;
          }
        }
      };
      const handleMouseUp = () => {
        const nextAttributes: Record<string, unknown> = { width: latestWidth, caption: getCurrentCaption() };
        if (latestHeight > 0) nextAttributes.height = latestHeight;
        if (isFloating) {
          nextAttributes.x = latestX;
          nextAttributes.y = latestY;
        }
        updateAttributes(nextAttributes);
        requestAnimationFrame(() => applyFloatingImageWrap(editorElement));
        setIsResizing(false);
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        window.removeEventListener("blur", handleMouseUp);
      };
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("blur", handleMouseUp);
    },
    [defaultWidth, editor, getCurrentCaption, getPos, isFloating, storedHeight, storedX, storedY, updateAttributes]
  );

  const handleMoveStart = useCallback(
    (event: MouseEvent | ReactMouseEvent<HTMLElement>) => {
      if (!editor.isEditable) return;
      if (event.button !== 0) return;
      if ((event.target as HTMLElement | null)?.closest(".editor-image-resize-corner, .editor-image-caption-control, .editor-image-caption-input")) return;
      event.preventDefault();
      event.stopPropagation();
      const wrapper = wrapperRef.current;
      if (!wrapper) {
        return;
      }
      const startClientX = event.clientX;
      const startClientY = event.clientY;
      const wrapperRect = wrapper.getBoundingClientRect();
      setIsMoving(true);
      const editorElement = editor.view.dom as HTMLElement;
      const initialEditorRect = editorElement.getBoundingClientRect();
      const startX = storedX ?? Math.max(0, Math.round(wrapperRect.left - initialEditorRect.left));
      const startY = storedY ?? Math.max(0, Math.round(wrapperRect.top - initialEditorRect.top));
      const imageRect = imageRef.current?.getBoundingClientRect();
      const floatingWidth = clampImageWidth(imageRect?.width || storedWidth || defaultWidth);
      const floatingHeight = Math.max(1, Math.round(imageRect?.height || storedHeight || 1));
      const pointerOffsetX = event.clientX - wrapperRect.left;
      const pointerOffsetY = event.clientY - wrapperRect.top;
      let latestX = startX;
      let latestY = startY;
      let hasMoved = false;
      let dragGhost: HTMLElement | null = null;
      const handleMouseMove = (moveEvent: MouseEvent) => {
        moveEvent.preventDefault();
        moveEvent.stopPropagation();
        const deltaX = moveEvent.clientX - startClientX;
        const deltaY = moveEvent.clientY - startClientY;
        if (!hasMoved && Math.abs(deltaX) < 3 && Math.abs(deltaY) < 3) return;
        if (!hasMoved) {
          hasMoved = true;
          dragGhost = wrapper.cloneNode(true) as HTMLElement;
          dragGhost.classList.add("editor-image-drag-ghost");
          dragGhost.style.position = "fixed";
          dragGhost.style.left = `${wrapperRect.left}px`;
          dragGhost.style.top = `${wrapperRect.top}px`;
          dragGhost.style.width = `${wrapperRect.width}px`;
          dragGhost.style.height = `${wrapperRect.height}px`;
          dragGhost.style.margin = "0";
          dragGhost.style.pointerEvents = "none";
          dragGhost.style.zIndex = "9999";
          document.body.appendChild(dragGhost);
          wrapper.style.visibility = "hidden";
        }
        const nextViewportLeft = Math.round(moveEvent.clientX - pointerOffsetX);
        const nextViewportTop = Math.round(moveEvent.clientY - pointerOffsetY);
        if (dragGhost) {
          dragGhost.style.left = `${nextViewportLeft}px`;
          dragGhost.style.top = `${nextViewportTop}px`;
        }
        const currentEditorRect = editorElement.getBoundingClientRect();
        const maxX = Math.max(0, editorElement.clientWidth - floatingWidth);
        latestX = Math.max(0, Math.min(maxX, Math.round(nextViewportLeft - currentEditorRect.left)));
        latestY = Math.max(0, Math.round(nextViewportTop - currentEditorRect.top));
        const requiredHeight = latestY + wrapper.offsetHeight + 120;
        if (requiredHeight > editorElement.scrollHeight) {
          editorElement.style.minHeight = `${requiredHeight}px`;
        }
      };
      const handleMouseUp = (upEvent?: MouseEvent | Event) => {
        upEvent?.preventDefault();
        upEvent?.stopPropagation();
        if (dragGhost) {
          dragGhost.remove();
          dragGhost = null;
        }
        wrapper.style.removeProperty("visibility");
        if (hasMoved) {
          wrapper.style.position = "absolute";
          wrapper.style.left = `${latestX}px`;
          wrapper.style.top = `${latestY}px`;
          updateEditorNodeAttributes(editor, getPos, { x: latestX, y: latestY, width: floatingWidth, height: floatingHeight, caption: getCurrentCaption() });
          requestAnimationFrame(() => {
            selectEditorNode(editor, getPos);
            applyFloatingImageWrap(editorElement);
          });
        } else {
          selectEditorNode(editor, getPos);
        }
        setIsMoving(false);
        document.removeEventListener("mousemove", handleMouseMove, true);
        document.removeEventListener("mouseup", handleMouseUp, true);
        window.removeEventListener("blur", handleMouseUp, true);
      };
      document.addEventListener("mousemove", handleMouseMove, true);
      document.addEventListener("mouseup", handleMouseUp, true);
      window.addEventListener("blur", handleMouseUp, true);
    },
    [defaultWidth, editor, getCurrentCaption, getPos, storedHeight, storedWidth, storedX, storedY, updateAttributes]
  );

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const handleNativeMouseDown = (event: MouseEvent) => {
      const resizeHandle = (event.target as HTMLElement | null)?.closest<HTMLElement>(".editor-image-resize-corner");
      const corner = resizeHandle?.dataset.resizeCorner as ImageResizeCorner | undefined;
      if (corner && IMAGE_RESIZE_CORNERS.includes(corner)) {
        handleResizeStart(event, corner);
        return;
      }
      handleMoveStart(event);
    };
    wrapper.addEventListener("mousedown", handleNativeMouseDown, true);
    return () => {
      wrapper.removeEventListener("mousedown", handleNativeMouseDown, true);
    };
  }, [handleMoveStart, handleResizeStart]);

  return (
    <NodeViewWrapper
      as="figure"
      ref={wrapperRef}
      className={`editor-image-node${selected ? " is-selected" : ""}${isResizing ? " is-resizing" : ""}${isMoving ? " is-moving" : ""}`}
      contentEditable={false}
      draggable={false}
      data-align={align}
      data-x={storedX != null ? String(storedX) : undefined}
      data-y={storedY != null ? String(storedY) : undefined}
      onDragStart={(event: ReactMouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onContextMenu={(event: ReactMouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        selectEditorNode(editor, getPos);
      }}
      style={
        isFloating
          ? {
              width: `${storedWidth ?? defaultWidth}px`,
              maxWidth: "100%",
              left: `${storedX}px`,
              top: `${storedY}px`
            }
          : { width: `${storedWidth ?? defaultWidth}px`, maxWidth: "100%" }
      }
    >
      <img
        ref={imageRef}
        src={node.attrs.src}
        alt={node.attrs.alt ?? ""}
        title={node.attrs.title ?? ""}
        draggable={false}
        onDragStart={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        style={storedHeight != null ? { height: `${storedHeight}px`, objectFit: "contain" } : undefined}
        onLoad={(event) => {
          const target = event.currentTarget;
          const nextNaturalWidth = Number.isFinite(target.naturalWidth) && target.naturalWidth > 0 ? target.naturalWidth : null;
          setNaturalWidth(nextNaturalWidth);
          requestAnimationFrame(() => applyFloatingImageWrap(editor.view.dom as HTMLElement));
        }}
      />
      {caption || captionEditing ? (
        <textarea
          ref={captionInputRef}
          className="editor-image-caption-input"
          value={captionDraft}
          placeholder="Add caption..."
          rows={2}
          readOnly={!editor.isEditable}
          autoFocus={captionEditing}
          onMouseDown={(event) => {
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
          }}
          onChange={(event) => setCaptionDraft(event.target.value)}
          onBlur={() => {
            const nextCaption = captionDraft.trim();
            updateAttributes({ caption: nextCaption });
            setCaptionEditing(nextCaption.length > 0);
          }}
        />
      ) : editor.isEditable ? (
        <button
          type="button"
          className="editor-image-caption-control"
          aria-label="Add image caption"
          title="Add caption"
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            startCaptionEditing();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            startCaptionEditing();
          }}
        >
          <Plus size={12} />
        </button>
      ) : null}
      {editor.isEditable ? (
        <>
          {IMAGE_RESIZE_CORNERS.map((corner) => (
            <button
              key={corner}
              type="button"
              className={`editor-image-resize-corner editor-image-resize-${corner}`}
              aria-label={`Resize image from ${corner.replace("-", " ")}`}
              data-resize-corner={corner}
              onMouseDown={(event) => handleResizeStart(event, corner)}
              tabIndex={-1}
            />
          ))}
        </>
      ) : null}
    </NodeViewWrapper>
  );
}

function NotebookDividerView({ node, editor, updateAttributes, selected }: NodeViewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const variantMenuRef = useRef<HTMLDivElement | null>(null);
  const title = typeof node.attrs.title === "string" ? node.attrs.title : "";
  const meta = typeof node.attrs.meta === "string" ? node.attrs.meta : "";
  const variant = normalizeNotebookDividerVariant(node.attrs.variant);
  const hasTitle = title.trim().length > 0;
  const hasMeta = meta.trim().length > 0;
  const [variantMenuPos, setVariantMenuPos] = useState<{ x: number; y: number } | null>(null);
  const sectionId =
    typeof node.attrs.sectionId === "string" && node.attrs.sectionId.trim()
      ? node.attrs.sectionId.trim()
      : createNotebookDividerId();
  const titleInputSize = Math.max(12, Math.min(96, Math.max(title.trim().length, 12) + 2));
  const metaInputSize = Math.max(12, Math.min(96, Math.max(meta.trim().length, 12) + 2));

  useEffect(() => {
    if (sectionId !== node.attrs.sectionId) {
      updateAttributes({ sectionId });
    }
  }, [node.attrs.sectionId, sectionId, updateAttributes]);

  useEffect(() => {
    if (!variantMenuPos) return;
    const handleClose = () => setVariantMenuPos(null);
    window.addEventListener("mousedown", handleClose);
    window.addEventListener("scroll", handleClose, true);
    return () => {
      window.removeEventListener("mousedown", handleClose);
      window.removeEventListener("scroll", handleClose, true);
    };
  }, [variantMenuPos]);

  useEffect(() => {
    if (!variantMenuPos || !variantMenuRef.current) return;
    const rect = variantMenuRef.current.getBoundingClientRect();
    const padding = 8;
    let nextX = variantMenuPos.x;
    let nextY = variantMenuPos.y;
    if (rect.right > window.innerWidth - padding) {
      nextX = Math.max(padding, nextX - (rect.right - (window.innerWidth - padding)));
    }
    if (rect.bottom > window.innerHeight - padding) {
      nextY = Math.max(padding, nextY - (rect.bottom - (window.innerHeight - padding)));
    }
    if (rect.left < padding) {
      nextX = padding;
    }
    if (rect.top < padding) {
      nextY = padding;
    }
    if (nextX !== variantMenuPos.x || nextY !== variantMenuPos.y) {
      setVariantMenuPos({ x: nextX, y: nextY });
    }
  }, [variantMenuPos]);

  const handleDividerContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (!editor.isEditable) return;
    event.preventDefault();
    event.stopPropagation();
    setVariantMenuPos({ x: event.clientX, y: event.clientY });
  };

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element || !editor.isEditable) return;
    const openMenu = (clientX: number, clientY: number) => {
      setVariantMenuPos({ x: clientX, y: clientY });
    };
    const handleNativeContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      openMenu(event.clientX, event.clientY);
    };
    const handleNativeMouseDown = (event: MouseEvent) => {
      if (event.button !== 2) return;
      event.preventDefault();
      event.stopPropagation();
      openMenu(event.clientX, event.clientY);
    };
    element.addEventListener("contextmenu", handleNativeContextMenu, true);
    element.addEventListener("mousedown", handleNativeMouseDown, true);
    return () => {
      element.removeEventListener("contextmenu", handleNativeContextMenu, true);
      element.removeEventListener("mousedown", handleNativeMouseDown, true);
    };
  }, [editor.isEditable]);

  return (
    <NodeViewWrapper
      as="div"
      ref={wrapperRef}
      className={`notebook-divider-node variant-${variant}${selected ? " is-selected" : ""}${hasTitle ? " has-title" : ""}${hasMeta ? " has-meta" : ""}`}
      contentEditable={false}
      data-notebook-divider="true"
      data-section-id={sectionId}
      data-variant={variant}
      onContextMenuCapture={handleDividerContextMenu}
    >
      <span className="notebook-divider-line" aria-hidden="true" data-drag-handle />
      <div
        className="notebook-divider-card"
        data-drag-handle
        title={editor.isEditable ? "Right-click to change divider style" : undefined}
        onContextMenu={handleDividerContextMenu}
      >
        {editor.isEditable ? (
          <>
            <input
              type="text"
              value={title}
              size={titleInputSize}
              onChange={(event) => updateAttributes({ title: event.target.value })}
              onContextMenuCapture={handleDividerContextMenu}
              placeholder="Section header"
              className="notebook-divider-title-input"
            />
            <input
              type="text"
              value={meta}
              size={metaInputSize}
              onChange={(event) => updateAttributes({ meta: event.target.value })}
              onContextMenuCapture={handleDividerContextMenu}
              placeholder="Date or note"
              className="notebook-divider-meta-input"
            />
            {variantMenuPos ? (
              <div
                ref={variantMenuRef}
                className="notebook-divider-context-menu"
                style={{ top: variantMenuPos.y, left: variantMenuPos.x }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
              >
                {NOTEBOOK_DIVIDER_VARIANTS.map((option) => {
                  const OptionIcon = NOTEBOOK_DIVIDER_ICONS[option.value];
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`notebook-divider-context-option${variant === option.value ? " active" : ""}`}
                      onClick={() => {
                        updateAttributes({ variant: option.value });
                        setVariantMenuPos(null);
                      }}
                    >
                      <OptionIcon size={14} />
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="notebook-divider-title">{title || "Untitled section"}</div>
            {meta ? <div className="notebook-divider-meta">{meta}</div> : null}
          </>
        )}
      </div>
      <span className="notebook-divider-line" aria-hidden="true" data-drag-handle />
    </NodeViewWrapper>
  );
}

const ResizableImage = Image.extend({
  inline: false,
  group: "block",
  draggable: false,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => extractImageWidthFromElement(element as HTMLElement),
        renderHTML: (attributes) => {
          const width = parseImageDimensionValue(attributes.width);
          if (width == null) return {};
          return {
            width: String(width),
            "data-width": String(width)
          };
        }
      },
      height: {
        default: null,
        parseHTML: (element) => extractImageHeightFromElement(element as HTMLElement),
        renderHTML: (attributes) => {
          const height = parseImageHeightValue(attributes.height);
          if (height == null) return {};
          return {
            height: String(height),
            "data-height": String(height)
          };
        }
      },
      caption: {
        default: "",
        parseHTML: (element) => {
          const htmlElement = element as HTMLElement;
          return htmlElement.getAttribute("data-caption") ?? htmlElement.closest("figure")?.querySelector("figcaption")?.textContent ?? "";
        },
        renderHTML: (attributes) => {
          const caption = typeof attributes.caption === "string" ? attributes.caption.trim() : "";
          return caption ? { "data-caption": caption } : {};
        }
      },
      align: {
        default: "center",
        parseHTML: (element) => {
          const htmlElement = element as HTMLElement;
          const dataAlign = htmlElement.getAttribute("data-align");
          if (dataAlign) return normalizeImageAlign(dataAlign);
          const float = htmlElement.style.float?.trim().toLowerCase();
          if (float === "left" || float === "right") return float;
          if (htmlElement.style.marginLeft === "auto" && htmlElement.style.marginRight === "auto") {
            return "center";
          }
          return "left";
        },
        renderHTML: (attributes) => ({
          "data-align": normalizeImageAlign(attributes.align)
        })
      },
      x: {
        default: null,
        parseHTML: (element) => parseImagePositionValue((element as HTMLElement).getAttribute("data-x")),
        renderHTML: (attributes) => {
          const x = parseImagePositionValue(attributes.x);
          return x == null ? {} : { "data-x": String(x) };
        }
      },
      y: {
        default: null,
        parseHTML: (element) => parseImagePositionValue((element as HTMLElement).getAttribute("data-y")),
        renderHTML: (attributes) => {
          const y = parseImagePositionValue(attributes.y);
          return y == null ? {} : { "data-y": String(y) };
        }
      }
    };
  },
  renderHTML({ HTMLAttributes }) {
    const width = parseImageDimensionValue(HTMLAttributes.width);
    const height = parseImageHeightValue(HTMLAttributes.height);
    const align = normalizeImageAlign(HTMLAttributes.align);
    const x = parseImagePositionValue(HTMLAttributes.x);
    const y = parseImagePositionValue(HTMLAttributes.y);
    const styleParts: string[] = [];
    if (width != null) {
      styleParts.push(`width: ${width}px`);
    }
    if (height != null) {
      styleParts.push(`height: ${height}px`, "object-fit: contain");
    }
    if (x != null && y != null) {
      styleParts.push("position: absolute", `left: ${x}px`, `top: ${y}px`, "z-index: 2");
    } else if (align === "left" || align === "right") {
      styleParts.push(`float: ${align}`);
    } else {
      styleParts.push("display: block", "margin-left: auto", "margin-right: auto");
    }
    const nextAttributes = {
      ...HTMLAttributes,
      style: styleParts.join("; ")
    };
    return ["img", mergeAttributes(this.options.HTMLAttributes, nextAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ResizableImageView);
  }
});

const NotebookDivider = Node.create({
  name: "notebookDivider",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      sectionId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-section-id"),
        renderHTML: (attributes) =>
          attributes.sectionId ? { "data-section-id": attributes.sectionId } : {}
      },
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-title") ?? "",
        renderHTML: (attributes) =>
          attributes.title ? { "data-title": attributes.title } : {}
      },
      meta: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-meta") ?? "",
        renderHTML: (attributes) =>
          attributes.meta ? { "data-meta": attributes.meta } : {}
      },
      variant: {
        default: "capsule",
        parseHTML: (element) => normalizeNotebookDividerVariant(element.getAttribute("data-variant")),
        renderHTML: (attributes) => ({
          "data-variant": normalizeNotebookDividerVariant(attributes.variant)
        })
      }
    };
  },
  parseHTML() {
    return [{ tag: "div[data-notebook-divider]" }];
  },
  renderHTML({ HTMLAttributes }) {
    const title = getNotebookDividerAttribute(HTMLAttributes as Record<string, unknown>, "title").trim();
    const meta = getNotebookDividerAttribute(HTMLAttributes as Record<string, unknown>, "meta").trim();
    const variant = normalizeNotebookDividerVariant(
      getNotebookDividerAttribute(HTMLAttributes as Record<string, unknown>, "variant")
    );
    const restAttributes = { ...HTMLAttributes };
    delete (restAttributes as Record<string, unknown>).title;
    delete (restAttributes as Record<string, unknown>).meta;
    delete (restAttributes as Record<string, unknown>).variant;
    return [
      "div",
      mergeAttributes(this.options.HTMLAttributes, restAttributes, {
        "data-notebook-divider": "true",
        class: `notebook-divider-node variant-${variant}`,
        "data-variant": variant
      }),
      ["span", { class: "notebook-divider-line", "aria-hidden": "true" }],
      [
        "div",
        { class: "notebook-divider-card" },
        ["div", { class: "notebook-divider-title", "data-divider-title": "true" }, title || "Untitled section"],
        ...(meta ? [["div", { class: "notebook-divider-meta", "data-divider-meta": "true" }, meta]] : [])
      ],
      ["span", { class: "notebook-divider-line", "aria-hidden": "true" }]
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(NotebookDividerView);
  }
});

type EditorProps = {
  contentHtml: string;
  onUpdate: (contentHtml: string) => void;
  registerSnapshotProvider?: (provider: (() => { contentHtml: string; widgets: Widget[] }) | null) => void;
  title: string;
  onTitleChange: (value: string) => void;
  defaultDividerVariant?: NotebookDividerVariant;
  registryItems: RegistryItem[];
  entries?: Entry[];
  readOnly?: boolean;
  enforceTitle?: boolean;
  onCreateRegistry?: (payload: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ id: number }>;
  onCreateRegistryFromWidget?: (widget: Widget) => Promise<{ registryId: number; widget: Widget | null }>;
  onAddRegistryLink?: (registryId: number, linkType: "uses" | "produces", details?: Record<string, unknown>) => void;
  onRegistryUsageChange?: (registryId: number, aliquotsUsed: number) => void;
  onWidgetsChange?: (widgets: Widget[]) => void;
  onImageAttachment?: (file: File) => Promise<void> | void;
};

export default function Editor({
  contentHtml,
  onUpdate,
  registerSnapshotProvider,
  title,
  onTitleChange,
  defaultDividerVariant = "capsule",
  registryItems,
  entries = [],
  readOnly = false,
  enforceTitle = true,
  onCreateRegistry,
  onCreateRegistryFromWidget,
  onAddRegistryLink,
  onRegistryUsageChange,
  onWidgetsChange,
  onImageAttachment
}: EditorProps) {
  const apiBaseUrl = getApiBaseUrl();
  const [contextOpen, setContextOpen] = useState(false);
  const [contextPos, setContextPos] = useState<{ x: number; y: number } | null>(null);
  const [contextCellPos, setContextCellPos] = useState<number | null>(null);
  const [contextInsertPos, setContextInsertPos] = useState<number | null>(null);
  const [contextMode, setContextMode] = useState<"table" | "inline">("inline");
  const [contextAction, setContextAction] = useState<"registry" | "entry" | "table">("registry");
  const [contextItemId, setContextItemId] = useState<number | null>(null);
  const [contextEntryId, setContextEntryId] = useState<number | null>(null);
  const [contextField, setContextField] = useState<string>("name");
  const [pillOpen, setPillOpen] = useState(false);
  const [pillItemId, setPillItemId] = useState<number | null>(null);
  const [quickRegistryOpen, setQuickRegistryOpen] = useState(false);
  const [quickRegistryName, setQuickRegistryName] = useState("");
  const [quickRegistryKind, setQuickRegistryKind] = useState("Primers");
  const [quickRegistryDescription, setQuickRegistryDescription] = useState("");
  const [quickRegistryStatus, setQuickRegistryStatus] = useState<string | null>(null);
  const lastSerializedContentHtmlRef = useRef<string | null>(contentHtml);
  const lastSerializedWidgetsRef = useRef<string | null>(null);
  const [quickPlasmidId, setQuickPlasmidId] = useState("");
  const [quickPlasmidInsert, setQuickPlasmidInsert] = useState("");
  const [quickBackbone, setQuickBackbone] = useState("");
  const [quickResistance, setQuickResistance] = useState<string[]>([]);
  const [quickPlasmidStatus, setQuickPlasmidStatus] = useState("");
  const [quickLocation, setQuickLocation] = useState("");
  const [quickPrimers, setQuickPrimers] = useState("");
  const [quickConcentration, setQuickConcentration] = useState("");
  const [quickSequenced, setQuickSequenced] = useState(false);
  const [quickSequenceAA, setQuickSequenceAA] = useState("");
  const [quickComments, setQuickComments] = useState("");
  const [quickAliquotLabel, setQuickAliquotLabel] = useState("");
  const [quickConcentrationMgMl, setQuickConcentrationMgMl] = useState("");
  const [quickConcentrationUm, setQuickConcentrationUm] = useState("");
  const [quickA260A280, setQuickA260A280] = useState("");
  const [quickMolecularWeightDa, setQuickMolecularWeightDa] = useState("");
  const [quickMolarExtinctionCoeff, setQuickMolarExtinctionCoeff] = useState("");
  const [quickStorageBuffer, setQuickStorageBuffer] = useState("");
  const [quickAliquotSizeUl, setQuickAliquotSizeUl] = useState("");
  const [quickPlasmidRefId, setQuickPlasmidRefId] = useState("");
  const [quickExpressionSystem, setQuickExpressionSystem] = useState("");
  const [quickSpecies, setQuickSpecies] = useState("");
  const [quickAvailable, setQuickAvailable] = useState(false);
  const [quickPreppedBy, setQuickPreppedBy] = useState("");
  const [quickPreppedOn, setQuickPreppedOn] = useState("");
  const [quickAliquotCount, setQuickAliquotCount] = useState("");
  const [quickGridId, setQuickGridId] = useState("");
  const [quickGridProject, setQuickGridProject] = useState("");
  const [quickGridType, setQuickGridType] = useState("");
  const [quickGridMaterial, setQuickGridMaterial] = useState("");
  const [quickGridMeshSize, setQuickGridMeshSize] = useState("");
  const [quickGridHoleSize, setQuickGridHoleSize] = useState("");
  const [quickGridThickness, setQuickGridThickness] = useState("");
  const [quickGridLotNumber, setQuickGridLotNumber] = useState("");
  const [quickGridStorageLocation, setQuickGridStorageLocation] = useState("");
  const [quickGridStatus, setQuickGridStatus] = useState("");
  const [quickSampleRefId, setQuickSampleRefId] = useState("");
  const [quickSampleConcentration, setQuickSampleConcentration] = useState("");
  const [quickSampleBuffer, setQuickSampleBuffer] = useState("");
  const [quickSampleAdditives, setQuickSampleAdditives] = useState("");
  const [quickAppliedVolumeUl, setQuickAppliedVolumeUl] = useState("");
  const [quickBlotTimeS, setQuickBlotTimeS] = useState("");
  const [quickBlotForce, setQuickBlotForce] = useState("");
  const [quickHumidityPercent, setQuickHumidityPercent] = useState("");
  const [quickTemperatureC, setQuickTemperatureC] = useState("");
  const [quickPlungeMedium, setQuickPlungeMedium] = useState("");
  const [quickGlowDischarge, setQuickGlowDischarge] = useState("");
  const [quickIceQuality, setQuickIceQuality] = useState("");
  const [quickMicroscope, setQuickMicroscope] = useState("");
  const [quickSessionId, setQuickSessionId] = useState("");
  const [quickMagnification, setQuickMagnification] = useState("");
  const [quickPixelSizeA, setQuickPixelSizeA] = useState("");
  const [quickDefocusRange, setQuickDefocusRange] = useState("");
  const [quickDoseEPerA2, setQuickDoseEPerA2] = useState("");
  const [quickMoviesCollected, setQuickMoviesCollected] = useState("");
  const [quickScreeningNotes, setQuickScreeningNotes] = useState("");
  const [quickBestAreas, setQuickBestAreas] = useState("");
  const [quickIssues, setQuickIssues] = useState("");
  const [quickLinkedDatasets, setQuickLinkedDatasets] = useState("");
  const [quickLinkedReports, setQuickLinkedReports] = useState("");
  const [quickRegistryInsertReference, setQuickRegistryInsertReference] = useState(true);
  const [quickRegistrySourceWidget, setQuickRegistrySourceWidget] = useState<Widget | null>(null);
  const [pendingWidgetType, setPendingWidgetType] = useState<string | null>(null);
  const [pendingWidgetInsertPos, setPendingWidgetInsertPos] = useState<number | null>(null);
  const formatNumericValue = (value?: number | null) => (value == null ? "" : String(value));

  const handleOpenRegistryFromWidget = (sourceWidget: Widget, prefill: WidgetRegistryPrefill) => {
    if (!onCreateRegistry) return;
    setQuickRegistryStatus(null);
    setQuickRegistryKind("Protein preparation");
    const label = (prefill.proteinName ?? sourceWidget.key ?? "").trim();
    setQuickRegistryName(label || "Protein preparation");
    setQuickAliquotLabel(label);
    setQuickRegistryDescription(`From widget #${sourceWidget.id}`);
    setQuickConcentrationMgMl(formatNumericValue(prefill.concentrationMgMl));
    setQuickConcentrationUm(formatNumericValue(prefill.concentrationUm));
    setQuickMolecularWeightDa(formatNumericValue(prefill.molecularWeightDa));
    setQuickAliquotSizeUl(formatNumericValue(prefill.aliquotSizeUl));
    setQuickAliquotCount(formatNumericValue(prefill.aliquotCount));
    // Volume isn't part of quick form; could add description or tags later if needed.
    setQuickRegistrySourceWidget(sourceWidget);
    setQuickRegistryOpen(true);
  };
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorContentRef = useRef<HTMLDivElement | null>(null);
  const enforcingTitleRef = useRef(false);
  const titleRef = useRef(title);
  const onTitleChangeRef = useRef(onTitleChange);
  const onUpdateRef = useRef(onUpdate);
  const onWidgetsChangeRef = useRef(onWidgetsChange);
  const [tableHover, setTableHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [formulaEditing, setFormulaEditing] = useState<{ cellPos: number; tablePos: number | null } | null>(null);
  const [tableName, setTableName] = useState("");
  const [tableNamePos, setTableNamePos] = useState<number | null>(null);
  const [activeColorPicker, setActiveColorPicker] = useState<"text" | "highlight" | "cell" | null>(null);
  const [inlineFormatState, setInlineFormatState] = useState({
    fontFamily: DEFAULT_FONT_FAMILY,
    textColor: DEFAULT_TEXT_COLOR,
    highlightColor: DEFAULT_HIGHLIGHT_COLOR,
    cellBackgroundColor: DEFAULT_CELL_BACKGROUND_COLOR,
    cellHasBackgroundColor: false,
    inTableCell: false
  });
  const tableResizeActiveRef = useRef(false);
  const rowResizeActiveRef = useRef<{ rowEl: HTMLTableRowElement; startY: number; startHeight: number } | null>(null);
  const lastShiftClickRef = useRef<number>(0);
  const activeFormulaCellRef = useRef<HTMLElement | null>(null);
  const escapeHtml = (value: string) =>
    value.replace(/[&<>"]/g, (char) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case "\"":
          return "&quot;";
        default:
          return char;
      }
    });
  const ensureTitleInContent = (html: string, nextTitle: string) => {
    const trimmed = html.trim();
    if (!trimmed && !nextTitle) return "<h1></h1><p></p>";
    if (!trimmed) return `<h1>${escapeHtml(nextTitle)}</h1><p></p>`;
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, "text/html");
    const first = doc.body.firstElementChild;
    if (first && first.tagName === "H1") {
      return trimmed;
    }
    const titleHtml = nextTitle ? `<h1>${escapeHtml(nextTitle)}</h1>` : "<h1></h1>";
    return `${titleHtml}${trimmed}`;
  };
  const cellBackgroundAttribute = {
    default: null,
    parseHTML: (element: HTMLElement) =>
      normalizeCssColor(element.getAttribute("data-cell-background") ?? element.style.backgroundColor),
    renderHTML: (attributes: Record<string, unknown>) => {
      const backgroundColor = normalizeCssColor(attributes.backgroundColor);
      if (!backgroundColor) return {};
      return {
        "data-cell-background": backgroundColor,
        style: `background-color: ${backgroundColor}`
      };
    }
  };
  const FormulaTableCell = TableCell.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        backgroundColor: cellBackgroundAttribute,
        formula: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-formula"),
          renderHTML: (attributes) =>
            attributes.formula ? { "data-formula": attributes.formula } : {}
        },
        registryRef: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-registry-ref"),
          renderHTML: (attributes) =>
            attributes.registryRef ? { "data-registry-ref": attributes.registryRef } : {}
        }
      };
    }
  });
  const ColoredTableHeader = TiptapTableHeader.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        backgroundColor: cellBackgroundAttribute
      };
    }
  });
  const RegistryReference = Node.create({
    name: "registryReference",
    inline: true,
    group: "inline",
    atom: true,
    selectable: true,
    addAttributes() {
      return {
        itemId: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-registry-item"),
          renderHTML: (attributes) =>
            attributes.itemId ? { "data-registry-item": attributes.itemId } : {}
        },
        field: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-registry-field"),
          renderHTML: (attributes) =>
            attributes.field ? { "data-registry-field": attributes.field } : {}
        },
        display: {
          default: "",
          parseHTML: (element) => element.getAttribute("data-registry-display") ?? element.textContent ?? "",
          renderHTML: (attributes) =>
            attributes.display ? { "data-registry-display": attributes.display } : {}
        },
        numericValue: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-registry-numeric"),
          renderHTML: (attributes) =>
            attributes.numericValue != null ? { "data-registry-numeric": attributes.numericValue } : {}
        }
      };
    },
    parseHTML() {
      return [
        { tag: "span[data-registry-item]" },
        { tag: "a[data-registry-item]" }
      ];
    },
    renderHTML({ HTMLAttributes }) {
      return [
        "span",
        {
          ...HTMLAttributes,
          class: "registry-pill",
          contenteditable: "false",
          draggable: "false"
        },
        HTMLAttributes["data-registry-display"] || HTMLAttributes.display || "@Registry"
      ];
    }
  });
  const EntryReference = Node.create({
    name: "entryReference",
    inline: true,
    group: "inline",
    atom: true,
    selectable: true,
    addAttributes() {
      return {
        entryId: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-entry-id"),
          renderHTML: (attributes) =>
            attributes.entryId ? { "data-entry-id": attributes.entryId } : {}
        },
        display: {
          default: "",
          parseHTML: (element) => element.getAttribute("data-entry-display") ?? element.textContent ?? "",
          renderHTML: (attributes) =>
            attributes.display ? { "data-entry-display": attributes.display } : {}
        },
        href: {
          default: "",
          parseHTML: (element) => element.getAttribute("href") ?? "",
          renderHTML: (attributes) =>
            attributes.href ? { href: attributes.href } : {}
        }
      };
    },
    parseHTML() {
      return [
        { tag: "a[data-entry-id]" },
        { tag: "span[data-entry-id]" }
      ];
    },
    renderHTML({ HTMLAttributes }) {
      return [
        "a",
        {
          ...HTMLAttributes,
          class: "entry-pill",
          contenteditable: "false",
          draggable: "false"
        },
        HTMLAttributes["data-entry-display"] || HTMLAttributes.display || "@Entry"
      ];
    }
  });

  const initialContent = useMemo(() => {
    const next = enforceTitle ? ensureTitleInContent(contentHtml, title) : contentHtml || "";
    return normalizeNotebookImageSrcForRender(next, apiBaseUrl);
  }, [contentHtml, title, enforceTitle, apiBaseUrl]);

  useEffect(() => {
    titleRef.current = title;
  }, [title]);

  useEffect(() => {
    onTitleChangeRef.current = onTitleChange;
  }, [onTitleChange]);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    onWidgetsChangeRef.current = onWidgetsChange;
  }, [onWidgetsChange]);

  const emitEditorSnapshot = useCallback((activeEditor: any) => {
    if (!activeEditor) return;
    const heading = activeEditor.state.doc.firstChild;
    if (heading?.type.name === "heading" && heading.attrs.level === 1) {
      const nextTitle = heading.textContent ?? "";
      if (nextTitle !== titleRef.current) {
        onTitleChangeRef.current(nextTitle);
      }
    }

    const nextContentHtml = normalizeNotebookImageSrcForStorage(activeEditor.getHTML());
    if (nextContentHtml !== lastSerializedContentHtmlRef.current) {
      lastSerializedContentHtmlRef.current = nextContentHtml;
      onUpdateRef.current(nextContentHtml);
    }

    const nextWidgets = collectWidgetsFromEditor(activeEditor);
    const nextWidgetsJson = JSON.stringify(nextWidgets);
    if (nextWidgetsJson !== lastSerializedWidgetsRef.current) {
      lastSerializedWidgetsRef.current = nextWidgetsJson;
      onWidgetsChangeRef.current?.(nextWidgets);
    }
  }, []);

  const NamedTable = Table.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        name: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-table-name"),
          renderHTML: (attributes) =>
            attributes.name ? { "data-table-name": attributes.name } : {}
        }
      };
    }
  });
  const ResizableTableRow = TableRow.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        rowHeight: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-row-height"),
          renderHTML: (attributes) => {
            const raw = typeof attributes.rowHeight === "string" ? attributes.rowHeight.trim() : "";
            if (!raw) return {};
            const numeric = Number.parseFloat(raw.replace(/px$/i, ""));
            if (!Number.isFinite(numeric)) return {};
            const normalized = `${Math.max(22, Math.round(numeric))}px`;
            return {
              "data-row-height": normalized,
              style: `height: ${normalized}`
            };
          }
        }
      };
    }
  });
  const FontFamily = Extension.create({
    name: "fontFamily",
    addGlobalAttributes() {
      return [
        {
          types: ["textStyle"],
          attributes: {
            fontFamily: {
              default: null,
              parseHTML: (element) => element.style.fontFamily || null,
              renderHTML: (attributes) => {
                const fontFamily = typeof attributes.fontFamily === "string" ? attributes.fontFamily.trim() : "";
                if (!fontFamily) return {};
                return { style: `font-family: ${fontFamily}` };
              }
            }
          }
        }
      ];
    },
    addCommands() {
      return {
        setFontFamily:
          (fontFamily: string) =>
          ({ chain }: { chain: () => any }) =>
            chain()
              .setMark("textStyle", { fontFamily })
              .run(),
        unsetFontFamily:
          () =>
          ({ chain }: { chain: () => any }) =>
            chain()
              .setMark("textStyle", { fontFamily: null })
              .removeEmptyTextStyle()
              .run()
      };
    }
  });
  const editor = useEditor({
    extensions: [
      LabbookWidgetExtension.configure({
        onOpenRegistryFromWidget: handleOpenRegistryFromWidget,
        onRegistryUsageChange
      }),
      AtCommand.configure({
        onInsertEntry: ({ editor: commandEditor, range, entry }) => {
          const tr = commandEditor.state.tr.delete(range.from, range.to);
          const insertPos = tr.mapping.map(range.from);
          commandEditor.view.dispatch(tr);
          const attrs = {
            entryId: String(entry.id),
            display: `@${entry.title}`,
            href: `#entry-${entry.id}`
          };
          commandEditor.chain().focus().insertContentAt(insertPos, { type: "entryReference", attrs }).run();
        },
        onInsertRegistry: ({ editor: commandEditor, range, registry }) => {
          const tr = commandEditor.state.tr.delete(range.from, range.to);
          const insertPos = tr.mapping.map(range.from);
          commandEditor.view.dispatch(tr);
          performWidgetInsert("registrySnapshot", registry.id, insertPos, commandEditor);
          onAddRegistryLink?.(registry.id, "uses");
        },
        onInsertRegistryField: ({ editor: commandEditor, range, registry, field }) => {
          const tr = commandEditor.state.tr.delete(range.from, range.to);
          const insertPos = tr.mapping.map(range.from);
          commandEditor.view.dispatch(tr);
          const raw = getRegistryFieldValue(registry, field.id, registryItems).trim();
          const display = raw ? `@${registry.name}: ${raw}` : `@${registry.name}`;
          const numeric = Number.parseFloat(raw);
          commandEditor
            .chain()
            .focus()
            .insertContentAt(insertPos, {
              type: "registryReference",
              attrs: {
                itemId: String(registry.id),
                field: field.id,
                display,
                numericValue: Number.isFinite(numeric) ? String(numeric) : null
              }
            })
            .run();
          onAddRegistryLink?.(registry.id, "uses");
        },
        onOpenNewRegistry: ({ editor: commandEditor, range }) => {
          const tr = commandEditor.state.tr.delete(range.from, range.to);
          const insertPos = tr.mapping.map(range.from);
          commandEditor.view.dispatch(tr);
          setContextMode("inline");
          setContextInsertPos(insertPos);
          setContextOpen(false);
          setQuickRegistryStatus(null);
          setQuickRegistryOpen(true);
        },
        onInsertWidget: ({ editor: commandEditor, range, type }) => {
          commandEditor.chain().focus().setTextSelection(range.from).run();
          handleInsertWidget(type, null, range);
        },
        onInsertTable: ({ editor: commandEditor }) => {
          commandEditor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        }
      }),
      StarterKit,
      TextStyle,
      FontFamily,
      Color,
      Highlight.configure({ multicolor: true }),
      Link.configure({ openOnClick: false }),
      Underline,
      NotebookDivider,
      ResizableImage,
      NamedTable.configure({ resizable: true }),
      ResizableTableRow,
      ColoredTableHeader,
      FormulaTableCell,
      RegistryReference,
      EntryReference
    ],
    content: initialContent,
    editorProps: {
      attributes: {
        class: "editor"
      },
      handleKeyDown(view, event) {
        if (
          !event.defaultPrevented &&
          !event.isComposing &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          (event.key === "Backspace" || event.key === "Delete")
        ) {
          const { selection } = view.state;
          if (selection instanceof NodeSelection && selection.node.type.name === "image") {
            event.preventDefault();
            view.dispatch(view.state.tr.deleteSelection());
            return true;
          }
        }
        if (
          event.defaultPrevented ||
          event.isComposing ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.key.length !== 1
        ) {
          return false;
        }
        const { state } = view;
        const heading = state.doc.firstChild;
        const isEmptyEntry =
          heading &&
          heading.type.name === "heading" &&
          heading.attrs.level === 1 &&
          heading.textContent === "" &&
          state.doc.childCount <= 2 &&
          (state.doc.childCount === 1 ||
            (state.doc.child(1)?.type?.name === "paragraph" && state.doc.child(1).textContent === ""));
        if (
          isEmptyEntry
        ) {
          const { selection } = state;
          const inTitle =
            selection instanceof TextSelection &&
            selection.$from.parent.type.name === "heading" &&
            selection.$from.parent.attrs.level === 1;
          if (!inTitle) {
            let tr = state.tr;
            tr = tr.setSelection(TextSelection.create(tr.doc, 1));
            tr = tr.insertText(event.key);
            view.dispatch(tr);
            return true;
          }
        }
        const { selection } = state;
        if (!(selection instanceof NodeSelection)) return false;
        if (selection.node.type.name !== "labbookWidget") return false;
        const insertPos = selection.to;
        const nodeAfter = state.doc.nodeAt(insertPos);
        let tr = state.tr;
        if (!nodeAfter || nodeAfter.type.name !== "paragraph") {
          tr = tr.insert(insertPos, state.schema.nodes.paragraph.create());
        }
        tr = tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
        tr = tr.insertText(event.key);
        view.dispatch(tr);
        return true;
      }
    },
    editable: !readOnly,
    onCreate({ editor }) {
      if (!enforceTitle) return;
      const heading = editor.state.doc.firstChild;
      if (
        heading &&
        heading.type.name === "heading" &&
        heading.attrs.level === 1 &&
        heading.textContent === ""
      ) {
        editor.commands.setTextSelection(1);
      }
    },
    onUpdate({ editor }) {
      if (!enforcingTitleRef.current) {
        const firstNode = editor.state.doc.firstChild;
        if (!firstNode || firstNode.type.name !== "heading" || firstNode.attrs.level !== 1) {
          enforcingTitleRef.current = true;
          editor
            .chain()
            .focus()
            .insertContentAt(0, {
              type: "heading",
              attrs: { level: 1 },
              content: title ? [{ type: "text", text: title }] : []
            })
            .run();
          enforcingTitleRef.current = false;
        }
      }
      emitEditorSnapshot(editor);
    },
    onTransaction({ editor }) {
      emitEditorSnapshot(editor);
    }
  });

  useLayoutEffect(() => {
    if (!editor) return;
    const editorElement = editor.view.dom as HTMLElement;
    let frameId: number | null = null;
    let timeoutId: number | null = null;
    const scheduleWrap = () => {
      if (frameId != null) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        applyFloatingImageWrap(editorElement);
      });
    };
    const scheduleDeferredWrap = () => {
      if (timeoutId != null) window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        timeoutId = null;
        scheduleWrap();
      }, 80);
    };
    editor.on("transaction", scheduleDeferredWrap);
    window.addEventListener("resize", scheduleWrap);
    scheduleWrap();
    return () => {
      if (frameId != null) window.cancelAnimationFrame(frameId);
      if (timeoutId != null) window.clearTimeout(timeoutId);
      editor.off("transaction", scheduleDeferredWrap);
      window.removeEventListener("resize", scheduleWrap);
      restoreFloatingImageWrap(editorElement);
    };
  }, [editor]);

  useEffect(() => {
    if (!registerSnapshotProvider) return;
    if (!editor) {
      registerSnapshotProvider(null);
      return;
    }
    registerSnapshotProvider(() => ({
      contentHtml: normalizeNotebookImageSrcForStorage(editor.getHTML()),
      widgets: collectWidgetsFromEditor(editor)
    }));
    return () => registerSnapshotProvider(null);
  }, [editor, registerSnapshotProvider]);

  useEffect(() => {
    lastSerializedContentHtmlRef.current = contentHtml;
  }, [contentHtml]);

  const plasmidOptions = useMemo(
    () => registryItems.filter((item) => item.kind === "Plasmid"),
    [registryItems]
  );
  const proteinPrepOptions = useMemo(
    () => registryItems.filter((item) => item.kind === "Protein preparation"),
    [registryItems]
  );
  const resistanceOptions = ["Kan", "Amp", "Gen", "Spec", "Cam"];
  const backboneOptions = [
    "1-B",
    "1-C",
    "438-A",
    "438-B",
    "438-C",
    "438-D",
    "438-F",
    "438-E",
    "438-H",
    "438-G",
    "pUC19"
  ];

  useEffect(() => {
    (window as any).__labbookRegistryItems = registryItems;
  }, [registryItems]);

  useEffect(() => {
    (window as any).__labbookEntries = entries;
  }, [entries]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor) return;
    const syncInlineFormatState = () => {
      const fontFamily = normalizeToolbarFontFamily(editor.getAttributes("textStyle").fontFamily);
      const textColor = normalizeToolbarColor(editor.getAttributes("textStyle").color, DEFAULT_TEXT_COLOR);
      const highlightColor = normalizeToolbarColor(editor.getAttributes("highlight").color, DEFAULT_HIGHLIGHT_COLOR);
      const cell = getSelectedCell(editor);
      const normalizedCellBackground = normalizeCssColor(cell?.node?.attrs?.backgroundColor);
      const cellBackgroundColor = normalizeToolbarColor(
        normalizedCellBackground,
        DEFAULT_CELL_BACKGROUND_COLOR
      );
      const cellHasBackgroundColor = normalizedCellBackground != null;
      const inTableCell = Boolean(cell);
      setInlineFormatState((current) => {
        if (
          current.fontFamily === fontFamily &&
          current.textColor === textColor &&
          current.highlightColor === highlightColor &&
          current.cellBackgroundColor === cellBackgroundColor &&
          current.cellHasBackgroundColor === cellHasBackgroundColor &&
          current.inTableCell === inTableCell
        ) {
          return current;
        }
        return {
          fontFamily,
          textColor,
          highlightColor,
          cellBackgroundColor,
          cellHasBackgroundColor,
          inTableCell
        };
      });
    };
    syncInlineFormatState();
    editor.on("selectionUpdate", syncInlineFormatState);
    editor.on("transaction", syncInlineFormatState);
    return () => {
      editor.off("selectionUpdate", syncInlineFormatState);
      editor.off("transaction", syncInlineFormatState);
    };
  }, [editor]);

  useEffect(() => {
    if (!activeColorPicker) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".toolbar-color-group")) return;
      setActiveColorPicker(null);
    };
    window.addEventListener("mousedown", handlePointerDown);
    return () => window.removeEventListener("mousedown", handlePointerDown);
  }, [activeColorPicker]);

  useEffect(() => {
    if (activeColorPicker === "cell" && !inlineFormatState.inTableCell) {
      setActiveColorPicker(null);
    }
  }, [activeColorPicker, inlineFormatState.inTableCell]);

  useEffect(() => {
    if (!editor) return;
    const nextContent = normalizeNotebookImageSrcForRender(
      enforceTitle ? ensureTitleInContent(contentHtml, title) : contentHtml || "",
      apiBaseUrl
    );
    if (nextContent !== editor.getHTML()) {
      editor.commands.setContent(nextContent, false);
    }
  }, [contentHtml, editor, enforceTitle, title, apiBaseUrl]);

  useEffect(() => {
    if (!editor || !enforceTitle) return;
    const firstNode = editor.state.doc.firstChild;
    if (!firstNode || firstNode.type.name !== "heading" || firstNode.attrs.level !== 1) return;
    const currentHeading = firstNode.textContent ?? "";
    if (currentHeading === title) return;
    const headingType = editor.state.schema.nodes.heading;
    if (!headingType) return;
    const headingNode = headingType.create(
      { level: 1 },
      title ? [editor.state.schema.text(title)] : []
    );
    const tr = editor.state.tr.replaceWith(0, firstNode.nodeSize, headingNode);
    editor.view.dispatch(tr);
  }, [editor, enforceTitle, title]);

  useEffect(() => {
    if (!editor) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const pill = target?.closest("span[data-registry-item], a[data-registry-item]") as HTMLElement | null;
      if (!pill) return;
      event.preventDefault();
      event.stopPropagation();
      const itemId = Number(pill.getAttribute("data-registry-item"));
      if (!Number.isFinite(itemId)) return;
      setPillItemId(itemId);
      setPillOpen(true);
    };
    const dom = editor.view.dom;
    dom.addEventListener("click", handler, true);
    return () => dom.removeEventListener("click", handler, true);
  }, [editor]);

  useEffect(() => {
    if (!pillOpen) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".pill-overlay")) return;
      setPillOpen(false);
    };
    window.addEventListener("click", handler);
    return () => window.removeEventListener("click", handler);
  }, [pillOpen]);

  useEffect(() => {
    if (!editor) return;
    const updateTableSelection = () => {
      const { $from } = editor.state.selection;
      const table = findParentNodeClosestToPos($from, (node) => node.type.name === "table");
      if (!table) {
        setTableName("");
        setTableNamePos(null);
        return;
      }
      const name = (table.node.attrs.name as string | null) ?? "";
      setTableName(name);
      setTableNamePos(table.pos);
    };
    updateTableSelection();
    editor.on("selectionUpdate", updateTableSelection);
    return () => {
      editor.off("selectionUpdate", updateTableSelection);
    };
  }, [editor]);

  const applyTableName = () => {
    if (!editor) return;
    const selectionTable = findParentNodeClosestToPos(editor.state.selection.$from, (node) => node.type.name === "table");
    const targetPos = selectionTable?.pos ?? tableNamePos;
    if (targetPos == null) return;
    const tableNode = editor.state.doc.nodeAt(targetPos);
    if (!tableNode) return;
    const nextName = tableName.trim();
    const previousName = typeof tableNode.attrs?.name === "string" ? tableNode.attrs.name.trim() : "";
    const headingType = editor.state.schema.nodes.heading;
    let tr = editor.state.tr.setNodeMarkup(targetPos, undefined, {
      ...tableNode.attrs,
      name: nextName || null
    });
    if (!headingType || nextName.length === 0) {
      editor.view.dispatch(tr);
      return;
    }

    const resolved = tr.doc.resolve(targetPos);
    const depth = resolved.depth;
    const parent = resolved.node(depth);
    const tableIndex = resolved.index(depth);
    const prevIndex = tableIndex - 1;
    const hasPrevSibling = prevIndex >= 0;
    let prevNode: any | null = null;
    let prevPos: number | null = null;
    if (hasPrevSibling) {
      prevNode = parent.child(prevIndex);
      const parentStart = resolved.start(depth);
      let cursor = parentStart;
      for (let i = 0; i < prevIndex; i += 1) {
        cursor += parent.child(i).nodeSize;
      }
      prevPos = cursor;
    }

    const headingNode = headingType.create({ level: 2 }, editor.state.schema.text(nextName));
    const shouldUpdatePreviousHeading =
      prevNode &&
      prevPos != null &&
      prevNode.type.name === "heading" &&
      prevNode.attrs.level === 2 &&
      previousName.length > 0 &&
      prevNode.textContent.trim() === previousName;
    if (shouldUpdatePreviousHeading && prevPos != null) {
      tr = tr.replaceWith(prevPos, prevPos + prevNode.nodeSize, headingNode);
    } else {
      tr = tr.insert(targetPos, headingNode);
    }
    editor.view.dispatch(tr);
  };

  const handleLink = () => {
    if (!editor) return;
    const previousUrl = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Enter link URL", previousUrl ?? "");
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };

  const handleImage = () => {
    fileInputRef.current?.click();
  };

  const applyTextColor = (color: string | null) => {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (!color) {
      chain.unsetColor().run();
      return;
    }
    chain.setColor(color).run();
  };

  const applyFontFamily = (fontFamily: string) => {
    if (!editor) return;
    const chain = editor.chain().focus() as any;
    if (fontFamily === DEFAULT_FONT_FAMILY) {
      chain.unsetFontFamily().run();
      return;
    }
    chain.setFontFamily(fontFamily).run();
  };

  const applyHighlightColor = (highlightColor: string | null) => {
    if (!editor) return;
    if (!highlightColor) {
      const currentTextColor = normalizeToolbarColor(editor.getAttributes("textStyle").color, "");
      const chain = editor.chain().focus().unsetHighlight();
      if (currentTextColor === DARK_TEXT_ON_HIGHLIGHT || currentTextColor === LIGHT_TEXT_ON_HIGHLIGHT) {
        chain.unsetColor();
      }
      chain.run();
      return;
    }
    editor
      .chain()
      .focus()
      .setHighlight({ color: highlightColor })
      .setColor(getHighlightTextColor(highlightColor))
      .run();
  };

  const applyCellBackgroundColor = (backgroundColor: string | null) => {
    if (!editor) return;
    if (!getSelectedCell(editor)) return;
    const chain = editor.chain().focus() as any;
    chain.setCellAttribute("backgroundColor", backgroundColor).run();
  };

  const toggleColorPicker = (picker: "text" | "highlight" | "cell") => {
    setActiveColorPicker((current) => (current === picker ? null : picker));
  };

  const handleImageFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !editor) return;
    try {
      const uploadFile = await convertHeicFileToPngFile(file);
      const attachmentPromise = onImageAttachment ? Promise.resolve(onImageAttachment(uploadFile)) : Promise.resolve();
      const result = await uploadImage(uploadFile);
      const insertionPos = editor.state.selection.from;
      const coords = editor.view.coordsAtPos(insertionPos);
      const editorRect = editor.view.dom.getBoundingClientRect();
      const editorWidth = editor.view.dom.clientWidth || editorRect.width || DEFAULT_EDITOR_IMAGE_WIDTH;
      const defaultImageWidth = Math.min(DEFAULT_EDITOR_IMAGE_WIDTH, Math.max(MIN_EDITOR_IMAGE_WIDTH, editorWidth - 24));
      const maxX = Math.max(0, Math.round(editorWidth - defaultImageWidth));
      const x = Math.max(0, Math.min(maxX, Math.round(coords.left - editorRect.left)));
      const y = Math.max(0, Math.round(coords.top - editorRect.top));
      editor
        .chain()
        .focus()
        .insertContent({
          type: "image",
          attrs: {
            src: toApiUrl(result.url),
            align: "center",
            x,
            y,
            width: defaultImageWidth
          }
        })
        .run();
      await attachmentPromise;
    } catch {
      // no-op for now; could add toast later
    } finally {
      event.target.value = "";
    }
  };

  const handleTable = () => {
    if (!editor) return;
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  };

  const handleInsertDivider = () => {
    if (!editor) return;
    const insertPos = editor.state.selection.from;
    const selection = editor.state.selection;
    const selectedText =
      selection.empty
        ? ""
        : editor.state.doc
            .textBetween(selection.from, selection.to, " ", " ")
            .replace(/\s+/g, " ")
            .trim();
    const dividerNode = {
      type: "notebookDivider",
      attrs: {
        sectionId: createNotebookDividerId(),
        title: selectedText,
        meta: createNotebookDividerTimestamp(),
        variant: defaultDividerVariant
      }
    };
    const resolved = editor.state.doc.resolve(insertPos);
    const parentText = resolved.parent.isTextblock ? resolved.parent.textContent ?? "" : "";
    if (resolved.parent.isTextblock && parentText.trim().length === 0) {
      const parentPos = resolved.before();
      editor
        .chain()
        .focus()
        .deleteSelection()
        .insertContentAt({ from: parentPos, to: parentPos + resolved.parent.nodeSize }, dividerNode)
        .run();
      return;
    }
    const chain = editor.chain().focus();
    if (!selection.empty) {
      chain.deleteSelection();
    }
    chain.insertContent(dividerNode).run();
  };

  const performWidgetInsert = (
    type: string,
    registryId?: number | null,
    insertPos?: number | null,
    targetEditor?: any
  ) => {
    const activeEditor = targetEditor ?? editor;
    if (!activeEditor) return;
    const widgetId = nextWidgetId(activeEditor.getHTML());
    const widget = buildWidgetForInsert(type, widgetId, registryItems, registryId ?? undefined);
    const contextWidgets = collectWidgetsFromEditor(activeEditor);
    const wiredWidget = autoWireWidget(widget, contextWidgets);
    const widgetNode = {
      type: "labbookWidget",
      attrs: {
        widgetId: wiredWidget.id,
        widgetJson: encodeWidget(wiredWidget)
      }
    };
    let replaceRange: { from: number; to: number } | null = null;
    if (insertPos == null) {
      insertPos = activeEditor.state.selection.from;
    }
    const resolved = activeEditor.state.doc.resolve(insertPos);
    if (resolved.parent.isTextblock) {
      const parentText = resolved.parent.textContent ?? "";
      const parentPos = resolved.before();
      if (parentText.trim().length === 0) {
        replaceRange = { from: parentPos, to: parentPos + resolved.parent.nodeSize };
      } else {
        insertPos = resolved.after();
      }
    }
    if (replaceRange) {
      activeEditor.chain().focus().insertContentAt(replaceRange, widgetNode).run();
    } else {
      activeEditor.chain().focus().insertContentAt(insertPos, widgetNode).run();
    }
    const { state, view } = activeEditor;
    const { selection } = state;
    if (selection instanceof NodeSelection && selection.node.type.name === "labbookWidget") {
      const insertPos = selection.to;
      const nodeAfter = state.doc.nodeAt(insertPos);
      let tr = state.tr;
      if (!nodeAfter || nodeAfter.type.name !== "paragraph") {
        const paragraph = state.schema.nodes.paragraph.create();
        tr = tr.insert(insertPos, paragraph);
      }
      tr = tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
      view.dispatch(tr);
    }
  };

  const handleInsertWidget = (
    type: string,
    registryId?: number | null,
    insertRange?: { from: number; to: number } | null
  ) => {
    if (!editor) return;
    const plan = planWidgetInsert(type);
    if (plan.action === "prompt-registry" && registryId == null) {
      setPendingWidgetType(normalizeWidgetType(type));
      if (insertRange) {
        const tr = editor.state.tr.delete(insertRange.from, insertRange.to);
        const insertPos = tr.mapping.map(insertRange.from);
        editor.view.dispatch(tr);
        setPendingWidgetInsertPos(insertPos);
      } else {
        setPendingWidgetInsertPos(null);
      }
      return;
    }
    if (insertRange) {
      editor.chain().focus().deleteRange(insertRange).setTextSelection(insertRange.from).run();
    }
    performWidgetInsert(type, registryId);
  };

  const handleWidgetRegistrySelect = (item: RegistryItem) => {
    const type = pendingWidgetType;
    if (!type) return;
    setPendingWidgetType(null);
    const insertAt = pendingWidgetInsertPos;
    setPendingWidgetInsertPos(null);
    performWidgetInsert(type, item.id, insertAt ?? undefined);
  };

  const startFormulaEditing = () => {
    if (!editor) return;
    const cell = getSelectedCell(editor);
    if (!cell) return;
    const existingFormula = cell.node.attrs.formula as string | null;
    const cellText = cell.node.textContent ?? "";
    const seed = existingFormula || (cellText.trim().startsWith("=") ? cellText.trim() : "=");
    const tr = editor.state.tr;
    const mappedPos = tr.mapping.map(cell.pos);
    const paragraph = editor.schema.nodes.paragraph.create(null, editor.schema.text(seed));
    editor.view.dispatch(tr.replaceWith(mappedPos + 1, mappedPos + cell.node.nodeSize - 1, paragraph));
    editor.chain().focus().setTextSelection(mappedPos + 1 + seed.length).run();
    setFormulaEditing({ cellPos: mappedPos, tablePos: cell.tablePos });
  };

  const applyFormulaEditing = () => {
    if (!editor || !formulaEditing) return;
    const cellNode = editor.state.doc.nodeAt(formulaEditing.cellPos);
    if (!cellNode) {
      setFormulaEditing(null);
      return;
    }
    const normalized = (cellNode.textContent ?? "").trim();
    if (!normalized) {
      setFormulaEditing(null);
      return;
    }
    if (normalized === "=" || /[+\-*/(]$/.test(normalized)) {
      setFormulaEditing(null);
      return;
    }
    const withEquals = normalized.startsWith("=") ? normalized : `=${normalized}`;
    recalculateTables(editor, registryItems, formulaEditing.tablePos, new Map([[formulaEditing.cellPos, withEquals]]));
    setFormulaEditing(null);
  };

  const handleRecalculate = () => {
    if (!editor) return;
    recalculateTables(editor, registryItems);
  };
  const can = editor?.can();
  const contextItem = useMemo(
    () => registryItems.find((item) => item.id === contextItemId) ?? null,
    [registryItems, contextItemId]
  );
  const contextFields = useMemo(() => {
    const base = [
      { id: "name", label: "Name" },
      { id: "kind", label: "Kind" },
      { id: "description", label: "Description" }
    ];
    if (contextItem?.kind === "Plasmid") {
      base.push(
        { id: "plasmidId", label: "Plasmid ID" },
        { id: "insert", label: "Insert" },
        { id: "backbone", label: "Backbone" },
        { id: "resistance", label: "Resistance" },
        { id: "status", label: "Status" },
        { id: "location", label: "Location" },
        { id: "primers", label: "Primers" },
        { id: "concentrationNgUl", label: "Concentration (ng/uL)" },
        { id: "sequenced", label: "Sequenced?" },
        { id: "sequenceAA", label: "Sequence (AA)" },
        { id: "comments", label: "Comments" }
      );
    }
    if (contextItem?.kind === "Protein preparation") {
      base.push(
        { id: "aliquotLabel", label: "Aliquot label" },
        { id: "concentrationMgMl", label: "Concentration (mg/mL)" },
        { id: "concentrationUm", label: "Concentration (uM)" },
        { id: "a260a280", label: "A260/A280" },
        { id: "molecularWeightDa", label: "Molecular weight (Da)" },
        { id: "molarExtinctionCoeff", label: "Molar extinction coeff (M-1 cm-1)" },
        { id: "storageBuffer", label: "Storage buffer" },
        { id: "aliquotSizeUl", label: "Aliquot size (uL)" },
        { id: "plasmidRefId", label: "Plasmid" },
        { id: "expressionSystem", label: "Expression system" },
        { id: "species", label: "Species" },
        { id: "available", label: "Available?" },
        { id: "preppedBy", label: "Prepped by" },
        { id: "preppedOn", label: "Prepped on" },
        { id: "aliquotCount", label: "# Aliquots" },
        { id: "location", label: "Location" }
      );
    }
    if (contextItem?.kind === "Expression") {
      base.push(
        { id: "expressionPlasmidRefId", label: "Plasmid" },
        { id: "expressionStrain", label: "Expression strain" },
        { id: "virusRefId", label: "Virus used" },
        { id: "virusVolume", label: "Volume of virus used" },
        { id: "startDate", label: "Start date" },
        { id: "harvestDate", label: "Harvest date" },
        { id: "volumePerFlaskL", label: "Volume per flask (L)" },
        { id: "media", label: "Media" },
        { id: "totalVolumeL", label: "Total volume (L)" },
        { id: "iptgMm", label: "[IPTG] induction (mM)" },
        { id: "odInduction", label: "OD induction" },
        { id: "temperature", label: "Temperature" },
        { id: "inductionTime", label: "Induction time" },
        { id: "aliquot", label: "Aliquot" },
        { id: "yfpAtHarvest", label: "YFP at harvest" },
        { id: "purified", label: "Purified?" },
        { id: "expressionComment", label: "Comment" },
        { id: "location", label: "Location" }
      );
    }
    if (contextItem?.kind === "Primers") {
      base.push(
        { id: "primerId", label: "ID" },
        { id: "primerType", label: "Type" },
        { id: "primerSequence", label: "Sequence" },
        { id: "primerLength", label: "Length" },
        { id: "primerMw", label: "MW" },
        { id: "primerGcContent", label: "GC content" },
        { id: "primerTm", label: "Melting T (°C)" },
        { id: "primerCompany", label: "Company" },
        { id: "primerPurification", label: "Purification" },
        { id: "primerScaleUmol", label: "Scale (µmol)" },
        { id: "primerYieldUg", label: "Yield (µg)" },
        { id: "primerYieldNmol", label: "Yield (nmol)" },
        { id: "primerConcentrationUm", label: "Concentration (µM)" },
        { id: "primerConcentrationNgUl", label: "Concentration (ng/µL)" },
        { id: "primerComment", label: "Comment" }
      );
    }
    if (contextItem?.kind === "Cryo-EM Grid") {
      base.push(
        { id: "gridId", label: "Grid ID" },
        { id: "gridProject", label: "Project" },
        { id: "gridType", label: "Grid type" },
        { id: "gridMaterial", label: "Material" },
        { id: "gridMeshSize", label: "Mesh size" },
        { id: "gridHoleSize", label: "Hole size" },
        { id: "gridThickness", label: "Thickness" },
        { id: "gridLotNumber", label: "Lot number" },
        { id: "gridStorageLocation", label: "Storage location" },
        { id: "gridStatus", label: "Status" },
        { id: "sampleRefId", label: "Sample (Protein prep)" },
        { id: "sampleConcentration", label: "Sample concentration" },
        { id: "sampleBuffer", label: "Sample buffer" },
        { id: "sampleAdditives", label: "Sample additives" },
        { id: "appliedVolumeUl", label: "Applied volume (uL)" },
        { id: "blotTimeS", label: "Blot time (s)" },
        { id: "blotForce", label: "Blot force" },
        { id: "humidityPercent", label: "Humidity (%)" },
        { id: "temperatureC", label: "Temperature (C)" },
        { id: "plungeMedium", label: "Plunge medium" },
        { id: "glowDischarge", label: "Glow discharge" },
        { id: "iceQuality", label: "Ice quality" },
        { id: "microscope", label: "Microscope" },
        { id: "sessionId", label: "Session ID" },
        { id: "magnification", label: "Magnification" },
        { id: "pixelSizeA", label: "Pixel size (A)" },
        { id: "defocusRange", label: "Defocus range" },
        { id: "doseEPerA2", label: "Dose (e-/A^2)" },
        { id: "moviesCollected", label: "Movies collected" },
        { id: "screeningNotes", label: "Screening notes" },
        { id: "bestAreas", label: "Best areas" },
        { id: "issues", label: "Issues" },
        { id: "linkedDatasets", label: "Linked datasets" },
        { id: "linkedReports", label: "Linked reports" }
      );
    }
    return base;
  }, [contextItem]);

  const getContextValue = () => {
    if (!contextItem) return "";
    const meta = contextItem.metadata ?? {};
    switch (contextField) {
      case "name":
        return contextItem.name;
      case "kind":
        return contextItem.kind;
      case "description":
        return contextItem.description ?? "";
      case "plasmidId":
        return meta.plasmidId ?? "";
      case "insert":
        return meta.insert ?? "";
      case "backbone":
        return meta.backbone ?? "";
      case "resistance":
        return meta.resistance ?? "";
      case "status":
        return meta.status ?? "";
      case "location":
        return meta.location ?? "";
      case "primers":
        return meta.primers ?? "";
      case "concentrationNgUl":
        return meta.concentrationNgUl != null ? `${meta.concentrationNgUl}` : "";
      case "sequenced":
        return meta.sequenced ? "Yes" : "No";
      case "sequenceAA":
        return meta.sequenceAA ?? "";
      case "comments":
        return meta.comments ?? "";
      case "aliquotLabel":
        return meta.aliquotLabel ?? "";
      case "concentrationMgMl":
        return meta.concentrationMgMl != null ? `${meta.concentrationMgMl}` : "";
      case "concentrationUm":
        return meta.concentrationUm != null ? `${meta.concentrationUm}` : "";
      case "a260a280":
        return meta.a260a280 != null ? `${meta.a260a280}` : "";
      case "storageBuffer":
        return meta.storageBuffer ?? "";
      case "aliquotSizeUl":
        return meta.aliquotSizeUl != null ? `${meta.aliquotSizeUl}` : "";
      case "plasmidRefId": {
        const idValue = meta.plasmidRefId;
        if (idValue == null) return "";
        const linked = registryItems.find((item) => item.id === idValue);
        if (!linked) return `#${idValue}`;
        return linked.metadata?.plasmidId ? `${linked.name} (${linked.metadata.plasmidId})` : linked.name;
      }
      case "expressionSystem":
        return meta.expressionSystem ?? "";
      case "species":
        return meta.species ?? "";
      case "available":
        return meta.available ? "Yes" : "No";
      case "preppedBy":
        return meta.preppedBy ?? "";
      case "preppedOn":
        return meta.preppedOn ?? "";
      case "aliquotCount":
        return meta.aliquotCount != null ? `${meta.aliquotCount}` : "";
      case "expressionPlasmidRefId": {
        const idValue = meta.expressionPlasmidRefId;
        if (idValue == null) return "";
        const linked = registryItems.find((item) => item.id === idValue);
        if (!linked) return `#${idValue}`;
        return linked.metadata?.plasmidId ? `${linked.name} (${linked.metadata.plasmidId})` : linked.name;
      }
      case "expressionStrain":
        return meta.expressionStrain ?? "";
      case "virusRefId": {
        const idValue = meta.virusRefId;
        if (idValue == null) return "";
        const linked = registryItems.find((item) => item.id === idValue);
        return linked ? linked.name : `#${idValue}`;
      }
      case "virusVolume":
        return meta.virusVolume != null ? `${meta.virusVolume}` : "";
      case "startDate":
        return meta.startDate ?? "";
      case "harvestDate":
        return meta.harvestDate ?? "";
      case "volumePerFlaskL":
        return meta.volumePerFlaskL != null ? `${meta.volumePerFlaskL}` : "";
      case "media":
        return meta.media ?? "";
      case "totalVolumeL":
        return meta.totalVolumeL != null ? `${meta.totalVolumeL}` : "";
      case "iptgMm":
        return meta.iptgMm != null ? `${meta.iptgMm}` : "";
      case "odInduction":
        return meta.odInduction != null ? `${meta.odInduction}` : "";
      case "temperature":
        return meta.temperature != null ? `${meta.temperature}` : "";
      case "inductionTime":
        return meta.inductionTime ?? "";
      case "aliquot":
        return meta.aliquot ?? "";
      case "yfpAtHarvest":
        return meta.yfpAtHarvest ?? "";
      case "purified":
        return meta.purified ? "Yes" : "No";
      case "expressionComment":
        return meta.expressionComment ?? "";
      case "primerId":
        return meta.primerId ?? "";
      case "primerType":
        return meta.primerType ?? "";
      case "primerSequence":
        return meta.primerSequence ?? "";
      case "primerLength":
        return meta.primerLength != null ? `${meta.primerLength}` : "";
      case "primerMw":
        return meta.primerMw != null ? `${meta.primerMw}` : "";
      case "primerGcContent":
        return meta.primerGcContent != null ? `${meta.primerGcContent}` : "";
      case "primerTm":
        return meta.primerTm != null ? `${meta.primerTm}` : "";
      case "primerCompany":
        return meta.primerCompany ?? "";
      case "primerPurification":
        return meta.primerPurification ?? "";
      case "primerScaleUmol":
        return meta.primerScaleUmol != null ? `${meta.primerScaleUmol}` : "";
      case "primerYieldUg":
        return meta.primerYieldUg != null ? `${meta.primerYieldUg}` : "";
      case "primerYieldNmol":
        return meta.primerYieldNmol != null ? `${meta.primerYieldNmol}` : "";
      case "primerConcentrationUm":
        return meta.primerConcentrationUm != null ? `${meta.primerConcentrationUm}` : "";
      case "primerConcentrationNgUl":
        return meta.primerConcentrationNgUl != null ? `${meta.primerConcentrationNgUl}` : "";
      case "primerComment":
        return meta.primerComment ?? "";
      case "gridId":
        return meta.gridId ?? "";
      case "gridProject":
        return meta.gridProject ?? "";
      case "gridType":
        return meta.gridType ?? "";
      case "gridMaterial":
        return meta.gridMaterial ?? "";
      case "gridMeshSize":
        return meta.gridMeshSize ?? "";
      case "gridHoleSize":
        return meta.gridHoleSize ?? "";
      case "gridThickness":
        return meta.gridThickness ?? "";
      case "gridLotNumber":
        return meta.gridLotNumber ?? "";
      case "gridStorageLocation":
        return meta.gridStorageLocation ?? "";
      case "gridStatus":
        return meta.gridStatus ?? "";
      case "sampleRefId": {
        const idValue = meta.sampleRefId;
        if (idValue == null) return "";
        const linked = registryItems.find((item) => item.id === idValue);
        return linked ? linked.name : `#${idValue}`;
      }
      case "sampleConcentration":
        return meta.sampleConcentration ?? "";
      case "sampleBuffer":
        return meta.sampleBuffer ?? "";
      case "sampleAdditives":
        return meta.sampleAdditives ?? "";
      case "appliedVolumeUl":
        return meta.appliedVolumeUl != null ? `${meta.appliedVolumeUl}` : "";
      case "blotTimeS":
        return meta.blotTimeS != null ? `${meta.blotTimeS}` : "";
      case "blotForce":
        return meta.blotForce ?? "";
      case "humidityPercent":
        return meta.humidityPercent != null ? `${meta.humidityPercent}` : "";
      case "temperatureC":
        return meta.temperatureC != null ? `${meta.temperatureC}` : "";
      case "plungeMedium":
        return meta.plungeMedium ?? "";
      case "glowDischarge":
        return meta.glowDischarge ?? "";
      case "iceQuality":
        return meta.iceQuality ?? "";
      case "microscope":
        return meta.microscope ?? "";
      case "sessionId":
        return meta.sessionId ?? "";
      case "magnification":
        return meta.magnification != null ? `${meta.magnification}` : "";
      case "pixelSizeA":
        return meta.pixelSizeA != null ? `${meta.pixelSizeA}` : "";
      case "defocusRange":
        return meta.defocusRange ?? "";
      case "doseEPerA2":
        return meta.doseEPerA2 != null ? `${meta.doseEPerA2}` : "";
      case "moviesCollected":
        return meta.moviesCollected != null ? `${meta.moviesCollected}` : "";
      case "screeningNotes":
        return meta.screeningNotes ?? "";
      case "bestAreas":
        return meta.bestAreas ?? "";
      case "issues":
        return meta.issues ?? "";
      case "linkedDatasets":
        return meta.linkedDatasets ?? "";
      case "linkedReports":
        return meta.linkedReports ?? "";
      default:
        return "";
    }
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!editor || readOnly) return;
    const coords = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!coords) return;
    const resolved = editor.state.doc.resolve(coords.pos);
    const cell = findParentNodeClosestToPos(resolved, (node) =>
      ["tableCell", "tableHeader"].includes(node.type.name)
    );
    event.preventDefault();
    setContextPos({ x: event.clientX, y: event.clientY });
    setContextInsertPos(coords.pos);
    if (cell) {
      setContextMode("table");
      setContextCellPos(cell.pos);
    } else {
      setContextMode("inline");
      setContextCellPos(null);
    }
    setContextAction("registry");
    if (contextItemId == null && registryItems.length > 0) {
      setContextItemId(registryItems[0].id);
    }
    if (contextEntryId == null && entries.length > 0) {
      setContextEntryId(entries[0].id);
    }
    setContextOpen(true);
  };

  useEffect(() => {
    if (!contextFields.find((field) => field.id === contextField)) {
      setContextField("name");
    }
  }, [contextFields, contextField]);

  useEffect(() => {
    if (!contextOpen) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".context-menu")) return;
      setContextOpen(false);
    };
    window.addEventListener("click", handler);
    return () => window.removeEventListener("click", handler);
  }, [contextOpen]);

  const handleInsertRegistryValue = () => {
    if (!editor || !contextItem) return;
    const value = getContextValue();
    if (!value) return;
    const valueWithUnit =
      contextField === "concentrationNgUl" && value
        ? `${value} ng/uL`
        : contextField === "concentrationMgMl" && value
          ? `${value} mg/mL`
                    : contextField === "concentrationUm" && value
                      ? `${value} uM`
                      : contextField === "molecularWeightDa" && value
                        ? `${value} Da`
                        : contextField === "molarExtinctionCoeff" && value
                          ? `${value} M-1 cm-1`
                        : contextField === "aliquotSizeUl" && value
                          ? `${value} uL`
              : contextField === "volumePerFlaskL" && value
                ? `${value} L`
                : contextField === "totalVolumeL" && value
                  ? `${value} L`
                  : contextField === "iptgMm" && value
                    ? `${value} mM`
                    : contextField === "primerConcentrationUm" && value
                      ? `${value} µM`
                      : contextField === "primerConcentrationNgUl" && value
                        ? `${value} ng/µL`
                        : contextField === "appliedVolumeUl" && value
                          ? `${value} uL`
                          : contextField === "blotTimeS" && value
                            ? `${value} s`
                            : contextField === "humidityPercent" && value
                              ? `${value} %`
                              : contextField === "temperatureC" && value
                                ? `${value} C`
                                : contextField === "pixelSizeA" && value
                                  ? `${value} A`
                                  : contextField === "doseEPerA2" && value
                                    ? `${value} e-/A^2`
                    : value;
    const display = `@${contextItem.name}: ${valueWithUnit}`;
    const numericValue = Number.parseFloat(value);
    if (contextMode === "table" && contextCellPos != null) {
      let tr = editor.state.tr;
      const mappedPos = tr.mapping.map(contextCellPos);
      const cellNode = editor.state.doc.nodeAt(mappedPos);
      if (!cellNode) return;
      const registryRef = JSON.stringify({
        itemId: contextItem.id,
        field: contextField
      });
      tr = tr.setNodeMarkup(mappedPos, undefined, { ...cellNode.attrs, registryRef, formula: null });
      const paragraph = editor.schema.nodes.paragraph.create(
        null,
        editor.schema.nodes.registryReference.create({
          itemId: String(contextItem.id),
          field: contextField,
          display,
          numericValue: Number.isFinite(numericValue) ? String(numericValue) : null
        })
      );
      tr = tr.replaceWith(mappedPos + 1, mappedPos + cellNode.nodeSize - 1, paragraph);
      editor.view.dispatch(tr);
    } else if (contextMode === "inline" && contextInsertPos != null) {
      editor
        .chain()
        .focus()
        .insertContentAt(contextInsertPos, {
          type: "registryReference",
          attrs: {
            itemId: String(contextItem.id),
            field: contextField,
            display,
            numericValue: Number.isFinite(numericValue) ? String(numericValue) : null
          }
        })
        .run();
    }
    if (onAddRegistryLink) {
      onAddRegistryLink(contextItem.id, "uses");
    }
    setContextOpen(false);
  };

  const insertRegistryReference = (itemId: number, name: string, field: string, numericValue?: number | null) => {
    if (!editor) return;
    const display = `@${name}`;
    if (contextMode === "table" && contextCellPos != null) {
      let tr = editor.state.tr;
      const mappedPos = tr.mapping.map(contextCellPos);
      const cellNode = editor.state.doc.nodeAt(mappedPos);
      if (!cellNode) return;
      const registryRef = JSON.stringify({ itemId, field });
      tr = tr.setNodeMarkup(mappedPos, undefined, { ...cellNode.attrs, registryRef, formula: null });
      const paragraph = editor.schema.nodes.paragraph.create(
        null,
        editor.schema.nodes.registryReference.create({
          itemId: String(itemId),
          field,
          display,
          numericValue: numericValue != null && Number.isFinite(numericValue) ? String(numericValue) : null
        })
      );
      tr = tr.replaceWith(mappedPos + 1, mappedPos + cellNode.nodeSize - 1, paragraph);
      editor.view.dispatch(tr);
    } else {
      const insertPos = contextInsertPos ?? editor.state.selection.from;
      editor
        .chain()
        .focus()
        .insertContentAt(insertPos, {
          type: "registryReference",
          attrs: {
            itemId: String(itemId),
            field,
            display,
            numericValue: numericValue != null && Number.isFinite(numericValue) ? String(numericValue) : null
          }
        })
        .run();
    }
    if (onAddRegistryLink) {
      onAddRegistryLink(itemId, "uses");
    }
  };

  const handleQuickRegistryCreate = async () => {
    if (!onCreateRegistry) return;
    const trimmedName = quickRegistryName.trim();
    if (!trimmedName) {
      setQuickRegistryStatus("Name is required.");
      return;
    }
    if (quickRegistryKind === "Plasmid" && quickPlasmidId.trim()) {
      if (!/^p[A-Z]{2,4}\d{4}$/.test(quickPlasmidId.trim())) {
        setQuickRegistryStatus("Plasmid ID must be p + initials + 4 digits (e.g. pLF0001).");
        return;
      }
    }
    if (quickRegistryKind === "Plasmid" && quickConcentration.trim()) {
      const value = Number(quickConcentration);
      if (!Number.isFinite(value) || value <= 0) {
        setQuickRegistryStatus("Concentration (ng/uL) must be a positive number.");
        return;
      }
    }
    if (quickRegistryKind === "Protein preparation") {
      if (quickConcentrationMgMl.trim()) {
        const value = Number(quickConcentrationMgMl);
        if (!Number.isFinite(value) || value <= 0) {
          setQuickRegistryStatus("Concentration (mg/mL) must be a positive number.");
          return;
        }
      }
      if (quickConcentrationUm.trim()) {
        const value = Number(quickConcentrationUm);
        if (!Number.isFinite(value) || value <= 0) {
          setQuickRegistryStatus("Concentration (uM) must be a positive number.");
          return;
        }
      }
      if (quickA260A280.trim()) {
        const value = Number(quickA260A280);
        if (!Number.isFinite(value) || value < 0) {
          setQuickRegistryStatus("A260/A280 must be a non-negative number.");
          return;
        }
      }
      if (quickMolecularWeightDa.trim()) {
        const value = Number(quickMolecularWeightDa);
        if (!Number.isFinite(value) || value <= 0) {
          setQuickRegistryStatus("Molecular weight (Da) must be a positive number.");
          return;
        }
      }
      if (quickMolarExtinctionCoeff.trim()) {
        const value = Number(quickMolarExtinctionCoeff);
        if (!Number.isFinite(value) || value <= 0) {
          setQuickRegistryStatus("Molar extinction coefficient must be a positive number.");
          return;
        }
      }
      if (quickAliquotSizeUl.trim()) {
        const value = Number(quickAliquotSizeUl);
        if (!Number.isFinite(value) || value <= 0) {
          setQuickRegistryStatus("Aliquot size (uL) must be a positive number.");
          return;
        }
      }
      if (quickAliquotCount.trim()) {
        const value = Number(quickAliquotCount);
        if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
          setQuickRegistryStatus("Aliquot count must be a positive whole number.");
          return;
        }
      }
    }
    if (quickRegistryKind === "Cryo-EM Grid") {
      const numericChecks = [
        { value: quickAppliedVolumeUl, label: "Applied volume (uL)" },
        { value: quickBlotTimeS, label: "Blot time (s)" },
        { value: quickHumidityPercent, label: "Humidity (%)" },
        { value: quickTemperatureC, label: "Temperature (C)" },
        { value: quickMagnification, label: "Magnification" },
        { value: quickPixelSizeA, label: "Pixel size (A)" },
        { value: quickDoseEPerA2, label: "Dose (e-/A^2)" },
        { value: quickMoviesCollected, label: "Movies collected" }
      ];
      for (const item of numericChecks) {
        if (!item.value.trim()) continue;
        const parsed = Number(item.value);
        if (!Number.isFinite(parsed) || parsed < 0) {
          setQuickRegistryStatus(`${item.label} must be a non-negative number.`);
          return;
        }
      }
    }
    setQuickRegistryStatus(null);
    try {
      const metadata =
        quickRegistryKind === "Plasmid"
          ? {
              plasmidId: quickPlasmidId.trim() || undefined,
              insert: quickPlasmidInsert.trim() || undefined,
              backbone: quickBackbone.trim() || undefined,
              resistance: quickResistance.length ? quickResistance.join(", ") : undefined,
              status: quickPlasmidStatus.trim() || undefined,
              location: quickLocation.trim() || undefined,
              primers: quickPrimers.trim() || undefined,
              concentrationNgUl: quickConcentration.trim() ? Number(quickConcentration) : undefined,
              sequenced: quickSequenced,
              sequenceAA: quickSequenceAA.trim() || undefined,
              comments: quickComments.trim() || undefined
            }
          : quickRegistryKind === "Protein preparation"
            ? {
                aliquotLabel: quickAliquotLabel.trim() || undefined,
                concentrationMgMl: quickConcentrationMgMl.trim() ? Number(quickConcentrationMgMl) : undefined,
                concentrationUm: quickConcentrationUm.trim() ? Number(quickConcentrationUm) : undefined,
                a260a280: quickA260A280.trim() ? Number(quickA260A280) : undefined,
                molecularWeightDa: quickMolecularWeightDa.trim() ? Number(quickMolecularWeightDa) : undefined,
                molarExtinctionCoeff: quickMolarExtinctionCoeff.trim() ? Number(quickMolarExtinctionCoeff) : undefined,
                storageBuffer: quickStorageBuffer.trim() || undefined,
                aliquotSizeUl: quickAliquotSizeUl.trim() ? Number(quickAliquotSizeUl) : undefined,
                plasmidRefId: quickPlasmidRefId ? Number(quickPlasmidRefId) : undefined,
                expressionSystem: quickExpressionSystem.trim() || undefined,
                species: quickSpecies.trim() || undefined,
                available: quickAvailable,
                preppedBy: quickPreppedBy.trim() || undefined,
                preppedOn: quickPreppedOn || undefined,
                aliquotCount: quickAliquotCount.trim() ? Number(quickAliquotCount) : undefined,
                location: quickLocation.trim() || undefined
              }
            : quickRegistryKind === "Cryo-EM Grid"
              ? {
                  gridId: quickGridId.trim() || undefined,
                  gridProject: quickGridProject.trim() || undefined,
                  gridType: quickGridType.trim() || undefined,
                  gridMaterial: quickGridMaterial.trim() || undefined,
                  gridMeshSize: quickGridMeshSize.trim() || undefined,
                  gridHoleSize: quickGridHoleSize.trim() || undefined,
                  gridThickness: quickGridThickness.trim() || undefined,
                  gridLotNumber: quickGridLotNumber.trim() || undefined,
                  gridStorageLocation: quickGridStorageLocation.trim() || undefined,
                  gridStatus: quickGridStatus.trim() || undefined,
                  sampleRefId: quickSampleRefId ? Number(quickSampleRefId) : undefined,
                  sampleConcentration: quickSampleConcentration.trim() || undefined,
                  sampleBuffer: quickSampleBuffer.trim() || undefined,
                  sampleAdditives: quickSampleAdditives.trim() || undefined,
                  appliedVolumeUl: quickAppliedVolumeUl.trim() ? Number(quickAppliedVolumeUl) : undefined,
                  blotTimeS: quickBlotTimeS.trim() ? Number(quickBlotTimeS) : undefined,
                  blotForce: quickBlotForce.trim() || undefined,
                  humidityPercent: quickHumidityPercent.trim() ? Number(quickHumidityPercent) : undefined,
                  temperatureC: quickTemperatureC.trim() ? Number(quickTemperatureC) : undefined,
                  plungeMedium: quickPlungeMedium.trim() || undefined,
                  glowDischarge: quickGlowDischarge.trim() || undefined,
                  iceQuality: quickIceQuality.trim() || undefined,
                  microscope: quickMicroscope.trim() || undefined,
                  sessionId: quickSessionId.trim() || undefined,
                  magnification: quickMagnification.trim() ? Number(quickMagnification) : undefined,
                  pixelSizeA: quickPixelSizeA.trim() ? Number(quickPixelSizeA) : undefined,
                  defocusRange: quickDefocusRange.trim() || undefined,
                  doseEPerA2: quickDoseEPerA2.trim() ? Number(quickDoseEPerA2) : undefined,
                  moviesCollected: quickMoviesCollected.trim() ? Number(quickMoviesCollected) : undefined,
                  screeningNotes: quickScreeningNotes.trim() || undefined,
                  bestAreas: quickBestAreas.trim() || undefined,
                  issues: quickIssues.trim() || undefined,
                  linkedDatasets: quickLinkedDatasets.trim() || undefined,
                  linkedReports: quickLinkedReports.trim() || undefined
                }
              : null;
      const result = await onCreateRegistry({
        name: trimmedName,
        kind: quickRegistryKind,
        description: quickRegistryDescription.trim() || null,
        metadata
      });
      insertRegistryReference(result.id, trimmedName, "name");
      setQuickRegistryOpen(false);
      setContextOpen(false);
      setQuickRegistryName("");
      setQuickRegistryDescription("");
      setQuickRegistryKind("Primers");
      setQuickPlasmidId("");
      setQuickPlasmidInsert("");
      setQuickBackbone("");
      setQuickResistance([]);
      setQuickPlasmidStatus("");
      setQuickLocation("");
      setQuickPrimers("");
      setQuickConcentration("");
      setQuickSequenced(false);
      setQuickSequenceAA("");
      setQuickComments("");
      setQuickAliquotLabel("");
      setQuickConcentrationMgMl("");
      setQuickConcentrationUm("");
      setQuickA260A280("");
      setQuickMolecularWeightDa("");
      setQuickMolarExtinctionCoeff("");
      setQuickStorageBuffer("");
      setQuickAliquotSizeUl("");
      setQuickPlasmidRefId("");
      setQuickExpressionSystem("");
      setQuickSpecies("");
      setQuickAvailable(false);
      setQuickPreppedBy("");
      setQuickPreppedOn("");
      setQuickAliquotCount("");
      setQuickGridId("");
      setQuickGridProject("");
      setQuickGridType("");
      setQuickGridMaterial("");
      setQuickGridMeshSize("");
      setQuickGridHoleSize("");
      setQuickGridThickness("");
      setQuickGridLotNumber("");
      setQuickGridStorageLocation("");
      setQuickGridStatus("");
      setQuickSampleRefId("");
      setQuickSampleConcentration("");
      setQuickSampleBuffer("");
      setQuickSampleAdditives("");
      setQuickAppliedVolumeUl("");
      setQuickBlotTimeS("");
      setQuickBlotForce("");
      setQuickHumidityPercent("");
      setQuickTemperatureC("");
      setQuickPlungeMedium("");
      setQuickGlowDischarge("");
      setQuickIceQuality("");
      setQuickMicroscope("");
      setQuickSessionId("");
      setQuickMagnification("");
      setQuickPixelSizeA("");
      setQuickDefocusRange("");
      setQuickDoseEPerA2("");
      setQuickMoviesCollected("");
      setQuickScreeningNotes("");
      setQuickBestAreas("");
      setQuickIssues("");
      setQuickLinkedDatasets("");
      setQuickLinkedReports("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to create registry entry.";
      setQuickRegistryStatus(message);
    }
  };

  const handleInsertEntryReference = () => {
    if (!editor || contextEntryId == null) return;
    const entry = entries.find((candidate) => candidate.id === contextEntryId);
    if (!entry) return;
    const display = `@${entry.title}`;
    const attrs = {
      entryId: String(entry.id),
      display,
      href: `#entry-${entry.id}`
    };
    if (contextMode === "table" && contextCellPos != null) {
      editor.chain().focus().setTextSelection(contextCellPos + 1).insertContent({ type: "entryReference", attrs }).run();
    } else {
      editor.chain().focus().insertContent({ type: "entryReference", attrs }).run();
    }
    setContextOpen(false);
  };

  const pillItem = useMemo(
    () => registryItems.find((item) => item.id === pillItemId) ?? null,
    [registryItems, pillItemId]
  );

  const handleInsertTableHere = () => {
    if (!editor) return;
    if (contextInsertPos != null) {
      editor.chain().focus().setTextSelection(contextInsertPos).run();
    }
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    setContextOpen(false);
  };

  useEffect(() => {
    if (!editor) return;
    const container = editorContentRef.current;
    if (!container) return;
    const clearRowResizeStyles = (rowEl: HTMLTableRowElement) => {
      rowEl.style.removeProperty("height");
      Array.from(rowEl.cells).forEach((cell) => cell.style.removeProperty("height"));
    };
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".column-resize-handle")) {
        tableResizeActiveRef.current = true;
        setTableHover((prev) => (prev ? null : prev));
        return;
      }
      if (readOnly) return;
      const cell = target?.closest("td, th") as HTMLTableCellElement | null;
      if (!cell || !container.contains(cell)) return;
      const rowEl = cell.parentElement as HTMLTableRowElement | null;
      if (!rowEl) return;
      const rect = cell.getBoundingClientRect();
      const distanceToBottom = rect.bottom - event.clientY;
      const nearBottomEdge = distanceToBottom >= -1 && distanceToBottom <= 6;
      if (!nearBottomEdge) return;
      rowResizeActiveRef.current = {
        rowEl,
        startY: event.clientY,
        startHeight: rowEl.getBoundingClientRect().height
      };
      container.classList.add("row-resize-cursor");
      setTableHover((prev) => (prev ? null : prev));
      event.preventDefault();
      event.stopPropagation();
    };
    const handleMouseUp = () => {
      tableResizeActiveRef.current = false;
      const active = rowResizeActiveRef.current;
      if (!active) {
        container.classList.remove("row-resize-cursor");
        return;
      }
      const finalHeight = Math.max(22, Math.round(active.rowEl.getBoundingClientRect().height));
      clearRowResizeStyles(active.rowEl);
      rowResizeActiveRef.current = null;
      container.classList.remove("row-resize-cursor");
      if (readOnly) return;
      try {
        const rawPos = editor.view.posAtDOM(active.rowEl, 0);
        const safePos = Math.min(Math.max(rawPos, 0), editor.state.doc.content.size);
        const resolved = editor.state.doc.resolve(safePos);
        const row = findParentNodeClosestToPos(resolved, (node) => node.type.name === "tableRow");
        if (!row) return;
        const tr = editor.state.tr.setNodeMarkup(row.pos, undefined, {
          ...row.node.attrs,
          rowHeight: `${finalHeight}px`
        });
        editor.view.dispatch(tr);
      } catch {
        // no-op; keep editor stable if DOM -> doc mapping fails
      }
    };
    const handleMove = (event: MouseEvent) => {
      const activeRowResize = rowResizeActiveRef.current;
      if (activeRowResize) {
        const nextHeight = Math.max(22, Math.round(activeRowResize.startHeight + (event.clientY - activeRowResize.startY)));
        activeRowResize.rowEl.style.height = `${nextHeight}px`;
        Array.from(activeRowResize.rowEl.cells).forEach((cell) => {
          cell.style.height = `${nextHeight}px`;
        });
        setTableHover((prev) => (prev ? null : prev));
        return;
      }
      if (tableResizeActiveRef.current) {
        setTableHover((prev) => (prev ? null : prev));
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest(".column-resize-handle")) {
        setTableHover((prev) => (prev ? null : prev));
        return;
      }
      const cell = target?.closest("td, th") as HTMLTableCellElement | null;
      if (!cell || !container.contains(cell)) {
        container.classList.remove("row-resize-cursor");
        setTableHover((prev) => (prev ? null : prev));
        return;
      }
      if (!readOnly) {
        const rect = cell.getBoundingClientRect();
        const distanceToBottom = rect.bottom - event.clientY;
        const nearBottomEdge = distanceToBottom >= -1 && distanceToBottom <= 6;
        container.classList.toggle("row-resize-cursor", nearBottomEdge);
        if (nearBottomEdge) {
          setTableHover((prev) => (prev ? null : prev));
          return;
        }
      } else {
        container.classList.remove("row-resize-cursor");
      }
      const row = cell.parentElement as HTMLTableRowElement | null;
      if (!row) {
        container.classList.remove("row-resize-cursor");
        setTableHover((prev) => (prev ? null : prev));
        return;
      }
      const rowIndex = row.rowIndex + 1;
      const colIndex = cell.cellIndex + 1;
      const label = `${columnLabel(colIndex)}${rowIndex}`;
      const cellRect = cell.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const insetX = 4;
      const insetY = 3;
      const x = Math.max(0, cellRect.left - containerRect.left + insetX);
      const y = Math.max(0, cellRect.top - containerRect.top + insetY);
      setTableHover((prev) => {
        if (prev && prev.label === label && prev.x === x && prev.y === y) return prev;
        return { label, x, y };
      });
    };
    const handleLeave = () => {
      container.classList.remove("row-resize-cursor");
      setTableHover((prev) => (prev ? null : prev));
    };
    container.addEventListener("mousedown", handleMouseDown, true);
    container.addEventListener("mousemove", handleMove);
    container.addEventListener("mouseleave", handleLeave);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("blur", handleMouseUp);
    return () => {
      container.removeEventListener("mousedown", handleMouseDown, true);
      container.removeEventListener("mousemove", handleMove);
      container.removeEventListener("mouseleave", handleLeave);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
      container.classList.remove("row-resize-cursor");
    };
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor || !formulaEditing) return;
    const container = editorContentRef.current;
    if (!container) return;
    const handlePick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const cell = target?.closest("td, th") as HTMLTableCellElement | null;
      if (!cell || !container.contains(cell)) return;
      if (!event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      lastShiftClickRef.current = Date.now();
      const row = cell.parentElement as HTMLTableRowElement | null;
      if (!row) return;
      const rowIndex = row.rowIndex + 1;
      const colIndex = cell.cellIndex + 1;
      const label = `${columnLabel(colIndex)}${rowIndex}`;
      const cellNode = editor.state.doc.nodeAt(formulaEditing.cellPos);
      if (!cellNode) return;
      const current = (cellNode.textContent ?? "").trim();
      const needsOperator = current && /[A-Za-z0-9)]$/.test(current);
      const nextValue = current
        ? needsOperator
          ? `${current}+${label}`
          : `${current}${label}`
        : `=${label}`;
      const tr = editor.state.tr;
      const paragraph = editor.schema.nodes.paragraph.create(null, editor.schema.text(nextValue));
      const from = formulaEditing.cellPos + 1;
      const to = formulaEditing.cellPos + cellNode.nodeSize - 1;
      const nextTr = tr.replaceWith(from, to, paragraph);
      const mappedFrom = nextTr.mapping.map(from);
      editor.view.dispatch(nextTr);
      editor.chain().focus().setTextSelection(mappedFrom + 1 + nextValue.length).run();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyFormulaEditing();
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setFormulaEditing(null);
      }
    };
    container.addEventListener("mousedown", handlePick, true);
    container.addEventListener("keydown", handleKey);
    return () => {
      container.removeEventListener("mousedown", handlePick, true);
      container.removeEventListener("keydown", handleKey);
    };
  }, [editor, formulaEditing]);

  useEffect(() => {
    if (!editor) return;
    const handleKey = (event: KeyboardEvent) => {
      if (formulaEditing) return;
      if (event.key !== "=") return;
      const cell = getSelectedCell(editor);
      if (!cell) return;
      event.preventDefault();
      startFormulaEditing();
    };
    const dom = editor.view.dom;
    dom.addEventListener("keydown", handleKey);
    return () => {
      dom.removeEventListener("keydown", handleKey);
    };
  }, [editor, formulaEditing]);

  useEffect(() => {
    if (!editor) return;
    const handler = () => {
      if (!formulaEditing) return;
      if (Date.now() - lastShiftClickRef.current < 150) return;
      const cell = getSelectedCell(editor);
      if (!cell || cell.pos !== formulaEditing.cellPos) {
        applyFormulaEditing();
      }
    };
    editor.on("selectionUpdate", handler);
    return () => {
      editor.off("selectionUpdate", handler);
    };
  }, [editor, formulaEditing]);

  useEffect(() => {
    if (!editor) return;
    if (activeFormulaCellRef.current) {
      activeFormulaCellRef.current.classList.remove("formula-active");
      activeFormulaCellRef.current = null;
    }
    if (!formulaEditing) return;
    const domAtPos = editor.view.domAtPos(formulaEditing.cellPos + 1);
    const node = domAtPos.node as HTMLElement | null;
    const cell = node?.closest ? node.closest("td, th") : null;
    if (cell instanceof HTMLElement) {
      cell.classList.add("formula-active");
      activeFormulaCellRef.current = cell;
    }
  }, [editor, formulaEditing]);

  return (
    <div className="editor-shell" onContextMenu={handleContextMenu}>
      <div className={`editor-toolbar${readOnly ? " disabled" : ""}`}>
        <div className="editor-toolbar-group">
          <div className="editor-toolbar-group-controls">
            <div className="toolbar-font-family">
              <select
                value={inlineFormatState.fontFamily}
                onChange={(event) => applyFontFamily(event.target.value)}
                disabled={!editor || readOnly}
                title="Choose font"
                aria-label="Choose font"
                style={{
                  fontFamily:
                    FONT_FAMILY_OPTIONS.find((option) => option.value === inlineFormatState.fontFamily)?.cssValue || undefined
                }}
              >
                {FONT_FAMILY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value} style={{ fontFamily: option.cssValue || undefined }}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBold().run()}
              className={editor?.isActive("bold") ? "active" : ""}
              title="Bold"
            >
              <Bold size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleItalic().run()}
              className={editor?.isActive("italic") ? "active" : ""}
              title="Italic"
            >
              <Italic size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleUnderline().run()}
              className={editor?.isActive("underline") ? "active" : ""}
              title="Underline"
            >
              <UnderlineIcon size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleStrike().run()}
              className={editor?.isActive("strike") ? "active" : ""}
              title="Strikethrough"
            >
              <Strikethrough size={16} />
            </button>
            <div className={`toolbar-color-group${activeColorPicker === "text" ? " open" : ""}`}>
              <button
                type="button"
                className="toolbar-color-trigger toolbar-color-trigger-text"
                onClick={() => toggleColorPicker("text")}
                title="Choose text color"
                aria-label="Choose text color"
              >
                <span className="toolbar-text-color-button" aria-hidden="true">
                  <span className="toolbar-text-color-glyph">T</span>
                  <span className="toolbar-text-color-indicator" style={{ backgroundColor: inlineFormatState.textColor }} />
                </span>
              </button>
              {activeColorPicker === "text" ? (
                <div className="toolbar-color-popover" onMouseDown={(event) => event.stopPropagation()}>
                  <div className="toolbar-color-grid">
                    {TEXT_COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`toolbar-color-chip${inlineFormatState.textColor === color ? " active" : ""}`}
                        style={{ backgroundColor: color }}
                        onClick={() => {
                          applyTextColor(color);
                          setActiveColorPicker(null);
                        }}
                        aria-label={`Set text color ${color}`}
                        title={color}
                      />
                    ))}
                  </div>
                  <label className="toolbar-color-wheel">
                    <span>Custom</span>
                    <input
                      type="color"
                      value={inlineFormatState.textColor}
                      onChange={(event) => {
                        applyTextColor(event.target.value);
                        setActiveColorPicker(null);
                      }}
                      aria-label="Custom text color"
                    />
                  </label>
                </div>
              ) : null}
            </div>
            <div className={`toolbar-color-group${activeColorPicker === "highlight" ? " open" : ""}`}>
              <button
                type="button"
                className="toolbar-color-trigger toolbar-color-trigger-highlight"
                onClick={() => toggleColorPicker("highlight")}
                title="Choose highlight color"
                aria-label="Choose highlight color"
              >
                <span
                  className="toolbar-highlight-button"
                  aria-hidden="true"
                  style={{ ["--toolbar-highlight-color" as string]: inlineFormatState.highlightColor }}
                >
                  <Highlighter size={14} />
                  <span
                    className="toolbar-highlight-indicator"
                    style={{ backgroundColor: inlineFormatState.highlightColor }}
                  />
                </span>
              </button>
              {activeColorPicker === "highlight" ? (
                <div className="toolbar-color-popover" onMouseDown={(event) => event.stopPropagation()}>
                  <div className="toolbar-color-grid">
                    <button
                      type="button"
                      className={`toolbar-color-chip toolbar-color-chip-none${!editor?.isActive("highlight") ? " active" : ""}`}
                      onClick={() => {
                        applyHighlightColor(null);
                        setActiveColorPicker(null);
                      }}
                      aria-label="Remove highlight"
                      title="No highlight"
                    >
                      <span>None</span>
                    </button>
                    {HIGHLIGHT_COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`toolbar-color-chip${inlineFormatState.highlightColor === color && editor?.isActive("highlight") ? " active" : ""}`}
                        style={{ backgroundColor: color }}
                        onClick={() => {
                          applyHighlightColor(color);
                          setActiveColorPicker(null);
                        }}
                        aria-label={`Set highlight color ${color}`}
                        title={color}
                      />
                    ))}
                  </div>
                  <label className="toolbar-color-wheel">
                    <span>Custom</span>
                    <input
                      type="color"
                      value={inlineFormatState.highlightColor}
                      onChange={(event) => {
                        applyHighlightColor(event.target.value);
                        setActiveColorPicker(null);
                      }}
                      aria-label="Custom highlight color"
                    />
                  </label>
                </div>
              ) : null}
            </div>
          </div>
          <span className="editor-toolbar-group-label">Format</span>
        </div>
        <div className="editor-toolbar-group">
          <div className="editor-toolbar-group-controls">
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
              className={editor?.isActive("heading", { level: 2 }) ? "active" : ""}
              title="Heading 2"
            >
              <Heading2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
              className={editor?.isActive("heading", { level: 3 }) ? "active" : ""}
              title="Heading 3"
            >
              <Heading3 size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
              className={editor?.isActive("bulletList") ? "active" : ""}
              title="Bulleted list"
            >
              <List size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
              className={editor?.isActive("orderedList") ? "active" : ""}
              title="Numbered list"
            >
              <ListOrdered size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBlockquote().run()}
              className={editor?.isActive("blockquote") ? "active" : ""}
              title="Blockquote"
            >
              <Quote size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
              className={editor?.isActive("codeBlock") ? "active" : ""}
              title="Code block"
            >
              <Code2 size={16} />
            </button>
          </div>
          <span className="editor-toolbar-group-label">Structure</span>
        </div>
        <div className="editor-toolbar-group">
          <div className="editor-toolbar-group-controls">
            <button
              type="button"
              onClick={handleLink}
              className={editor?.isActive("link") ? "active" : ""}
              title="Insert or edit hyperlink"
            >
              <LinkIcon size={16} />
            </button>
            <button type="button" onClick={handleImage} title="Insert image">
              <ImageIcon size={16} />
            </button>
            <button type="button" onClick={handleTable} title="Insert table">
              <TableIcon size={16} />
            </button>
            <button type="button" onClick={handleInsertDivider} title="Insert divider section">
              <Minus size={16} />
            </button>
          </div>
          <span className="editor-toolbar-group-label">Insert</span>
        </div>
        <div className="editor-toolbar-group">
          <div className="editor-toolbar-group-controls">
            <div className={`toolbar-color-group${activeColorPicker === "cell" ? " open" : ""}`}>
              <button
                type="button"
                className="toolbar-color-trigger"
                onClick={() => toggleColorPicker("cell")}
                title="Choose table cell color"
                aria-label="Choose table cell color"
                disabled={!editor || readOnly || !inlineFormatState.inTableCell}
              >
                <span className="toolbar-color-swatch" style={{ backgroundColor: inlineFormatState.cellBackgroundColor }} />
              </button>
              {activeColorPicker === "cell" ? (
                <div className="toolbar-color-popover" onMouseDown={(event) => event.stopPropagation()}>
                  <div className="toolbar-color-grid">
                    <button
                      type="button"
                      className={`toolbar-color-chip toolbar-color-chip-none${!inlineFormatState.cellHasBackgroundColor ? " active" : ""}`}
                      onClick={() => {
                        applyCellBackgroundColor(null);
                        setActiveColorPicker(null);
                      }}
                      aria-label="Remove table cell color"
                      title="No cell color"
                    >
                      <span>None</span>
                    </button>
                    {CELL_BACKGROUND_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`toolbar-color-chip${inlineFormatState.cellBackgroundColor === color && inlineFormatState.inTableCell ? " active" : ""}`}
                        style={{ backgroundColor: color }}
                        onClick={() => {
                          applyCellBackgroundColor(color);
                          setActiveColorPicker(null);
                        }}
                        aria-label={`Set table cell color ${color}`}
                        title={color}
                      />
                    ))}
                  </div>
                  <label className="toolbar-color-wheel">
                    <span>Custom</span>
                    <input
                      type="color"
                      value={inlineFormatState.cellBackgroundColor}
                      onChange={(event) => {
                        applyCellBackgroundColor(event.target.value);
                        setActiveColorPicker(null);
                      }}
                      aria-label="Custom table cell color"
                    />
                  </label>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => editor?.chain().focus().addRowAfter().run()}
              disabled={!can?.addRowAfter?.()}
              title="Add row"
            >
              <TableRowsSplit size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().addColumnAfter().run()}
              disabled={!can?.addColumnAfter?.()}
              title="Add column"
            >
              <TableColumnsSplit size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().deleteRow().run()}
              disabled={!can?.deleteRow?.()}
              title="Delete row"
            >
              <Rows2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().deleteColumn().run()}
              disabled={!can?.deleteColumn?.()}
              title="Delete column"
            >
              <Columns2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().deleteTable().run()}
              disabled={!can?.deleteTable?.()}
              title="Delete table"
            >
              <Trash2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => (formulaEditing ? applyFormulaEditing() : startFormulaEditing())}
              title={formulaEditing ? "Apply formula" : "Formula"}
              className={formulaEditing ? "active" : ""}
            >
              <Sigma size={16} />
            </button>
            <button type="button" onClick={handleRecalculate} title="Recalculate">
              <RotateCcw size={16} />
            </button>
            {tableNamePos != null ? (
              <div className="toolbar-table-name">
                <input
                  value={tableName}
                  onChange={(event) => setTableName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      applyTableName();
                    }
                  }}
                  placeholder="Table name"
                  disabled={readOnly}
                />
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={applyTableName}
                  disabled={readOnly}
                  title="Apply table name"
                  aria-label="Apply table name"
                >
                  <Check size={16} />
                </button>
              </div>
            ) : null}
          </div>
          <span className="editor-toolbar-group-label">Table</span>
        </div>
        <div className="editor-toolbar-group editor-toolbar-group-history">
          <div className="editor-toolbar-group-controls">
            <button type="button" onClick={() => editor?.chain().focus().undo().run()} title="Undo">
              <Undo2 size={16} />
            </button>
            <button type="button" onClick={() => editor?.chain().focus().redo().run()} title="Redo">
              <Redo2 size={16} />
            </button>
          </div>
          <span className="editor-toolbar-group-label">History</span>
        </div>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.heic,.heif"
        onChange={handleImageFile}
        style={{ display: "none" }}
      />
      <div className="editor-content" ref={editorContentRef}>
        <EditorContent editor={editor} />
        {tableHover ? (
          <div className="table-hover-label" style={{ top: tableHover.y, left: tableHover.x }}>
            {tableHover.label}
          </div>
        ) : null}
        {contextOpen && contextPos ? (
          <div
            className="context-menu"
            style={{ top: contextPos.y, left: contextPos.x }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="context-menu-header">
              <span>Insert</span>
              <div className="context-menu-tabs">
                <button
                  type="button"
                  className={contextAction === "registry" ? "active" : ""}
                  onClick={() => setContextAction("registry")}
                >
                  Registry
                </button>
                <button
                  type="button"
                  className={contextAction === "entry" ? "active" : ""}
                  onClick={() => setContextAction("entry")}
                >
                  Entry
                </button>
                <button
                  type="button"
                  className={contextAction === "table" ? "active" : ""}
                  onClick={() => setContextAction("table")}
                >
                  Table
                </button>
              </div>
            </div>
            {contextAction === "registry" ? (
              <>
                {registryItems.length === 0 ? (
                  <p className="context-empty">No registry items available.</p>
                ) : (
                  <>
                    <select
                      value={contextItemId ?? ""}
                      onChange={(event) => setContextItemId(Number(event.target.value))}
                    >
                      {registryItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                    <select value={contextField} onChange={(event) => setContextField(event.target.value)}>
                      {contextFields.map((field) => (
                        <option key={field.id} value={field.id}>
                          {field.label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <div className="context-preview">
                  <span>Value</span>
                  <strong>{getContextValue() || "—"}</strong>
                </div>
                <button className="primary" type="button" onClick={handleInsertRegistryValue}>
                  {contextMode === "table" ? "Insert into cell" : "Insert reference"}
                </button>
                {onCreateRegistry ? (
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => {
                      setQuickRegistryOpen(true);
                      setContextOpen(false);
                    }}
                    disabled={readOnly}
                  >
                    New registry entry
                  </button>
                ) : null}
              </>
            ) : null}
            {contextAction === "entry" ? (
              <>
                {entries.length === 0 ? (
                  <p className="context-empty">No entries available.</p>
                ) : (
                  <select
                    value={contextEntryId ?? ""}
                    onChange={(event) => setContextEntryId(Number(event.target.value))}
                  >
                    {entries.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                )}
                <button className="primary" type="button" onClick={handleInsertEntryReference}>
                  {contextMode === "table" ? "Insert into cell" : "Insert reference"}
                </button>
              </>
            ) : null}
            {contextAction === "table" ? (
              <>
                <button className="primary" type="button" onClick={handleInsertTableHere}>
                  Insert 3×3 table
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {quickRegistryOpen ? (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal">
              <div className="modal-header">
                <div>
                  <h3>New registry entry</h3>
                  <p>Create and insert a reference.</p>
                </div>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    setQuickRegistryOpen(false);
                    setQuickRegistryStatus(null);
                  }}
                >
                  Close
                </button>
              </div>
              <div className="registry-form">
                <input
                  value={quickRegistryName}
                  onChange={(event) => setQuickRegistryName(event.target.value)}
                  placeholder="Name"
                />
                <select value={quickRegistryKind} onChange={(event) => setQuickRegistryKind(event.target.value)}>
                  {["Protein", "Primers", "Plasmid", "Expression", "Protein preparation", "Cryo-EM Grid", "Cell line", "Instrument"].map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
                {quickRegistryKind === "Plasmid" ? (
                  <>
                    <input
                      value={quickPlasmidId}
                      onChange={(event) => setQuickPlasmidId(event.target.value)}
                      placeholder="Plasmid ID (pXX0001)"
                    />
                    <input
                      value={quickPlasmidInsert}
                      onChange={(event) => setQuickPlasmidInsert(event.target.value)}
                      placeholder="Insert"
                    />
                    <input
                      value={quickBackbone}
                      onChange={(event) => setQuickBackbone(event.target.value)}
                      placeholder="Backbone"
                      list="quick-backbone-options"
                    />
                    <datalist id="quick-backbone-options">
                      {backboneOptions.map((option) => (
                        <option key={option} value={option} />
                      ))}
                    </datalist>
                    <div className="checkbox-group">
                      <span className="checkbox-label">Resistance</span>
                      <div className="checkbox-grid">
                        {resistanceOptions.map((option) => (
                          <label key={option} className="checkbox-row">
                            <input
                              type="checkbox"
                              checked={quickResistance.includes(option)}
                              onChange={(event) => {
                                setQuickResistance((prev) =>
                                  event.target.checked
                                    ? [...prev, option]
                                    : prev.filter((value) => value !== option)
                                );
                              }}
                            />
                            {option}
                          </label>
                        ))}
                      </div>
                    </div>
                    <input
                      value={quickPlasmidStatus}
                      onChange={(event) => setQuickPlasmidStatus(event.target.value)}
                      placeholder="Status"
                    />
                    <input
                      value={quickLocation}
                      onChange={(event) => setQuickLocation(event.target.value)}
                      placeholder="Location"
                    />
                    <input
                      value={quickPrimers}
                      onChange={(event) => setQuickPrimers(event.target.value)}
                      placeholder="Primers"
                    />
                    <input
                      value={quickConcentration}
                      onChange={(event) => setQuickConcentration(event.target.value)}
                      placeholder="Concentration (ng/uL)"
                    />
                    <input
                      value={quickSequenceAA}
                      onChange={(event) => setQuickSequenceAA(event.target.value)}
                      placeholder="Sequence of insert/ORF (AA)"
                    />
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={quickSequenced}
                        onChange={(event) => setQuickSequenced(event.target.checked)}
                      />
                      Sequenced?
                    </label>
                    <textarea
                      value={quickComments}
                      onChange={(event) => setQuickComments(event.target.value)}
                      rows={2}
                      placeholder="Comments"
                    />
                  </>
                ) : null}
                {quickRegistryKind === "Protein preparation" ? (
                  <>
                    <input
                      value={quickAliquotLabel}
                      onChange={(event) => setQuickAliquotLabel(event.target.value)}
                      placeholder="Aliquot label"
                    />
                    <input
                      value={quickConcentrationMgMl}
                      onChange={(event) => setQuickConcentrationMgMl(event.target.value)}
                      placeholder="Concentration (mg/mL)"
                    />
                    <input
                      value={quickConcentrationUm}
                      onChange={(event) => setQuickConcentrationUm(event.target.value)}
                      placeholder="Concentration (uM)"
                    />
                    <input
                      value={quickA260A280}
                      onChange={(event) => setQuickA260A280(event.target.value)}
                      placeholder="A260/A280"
                    />
                    <input
                      value={quickMolecularWeightDa}
                      onChange={(event) => setQuickMolecularWeightDa(event.target.value)}
                      placeholder="Molecular weight (Da)"
                    />
                    <input
                      value={quickMolarExtinctionCoeff}
                      onChange={(event) => setQuickMolarExtinctionCoeff(event.target.value)}
                      placeholder="Molar extinction coeff (M-1 cm-1)"
                    />
                    <input
                      value={quickStorageBuffer}
                      onChange={(event) => setQuickStorageBuffer(event.target.value)}
                      placeholder="Storage buffer"
                    />
                    <input
                      value={quickAliquotSizeUl}
                      onChange={(event) => setQuickAliquotSizeUl(event.target.value)}
                      placeholder="Aliquot size (uL)"
                    />
                    <select value={quickPlasmidRefId} onChange={(event) => setQuickPlasmidRefId(event.target.value)}>
                      <option value="">Linked plasmid</option>
                      {plasmidOptions.map((plasmid) => (
                        <option key={plasmid.id} value={plasmid.id}>
                          {plasmid.metadata?.plasmidId
                            ? `${plasmid.name} (${plasmid.metadata.plasmidId})`
                            : plasmid.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={quickExpressionSystem}
                      onChange={(event) => setQuickExpressionSystem(event.target.value)}
                      placeholder="Expression system"
                    />
                    <input value={quickSpecies} onChange={(event) => setQuickSpecies(event.target.value)} placeholder="Species" />
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={quickAvailable}
                        onChange={(event) => setQuickAvailable(event.target.checked)}
                      />
                      Available?
                    </label>
                    <input
                      value={quickPreppedBy}
                      onChange={(event) => setQuickPreppedBy(event.target.value)}
                      placeholder="Prepped by"
                    />
                    <input
                      type="date"
                      value={quickPreppedOn}
                      onChange={(event) => setQuickPreppedOn(event.target.value)}
                    />
                    <input
                      value={quickAliquotCount}
                      onChange={(event) => setQuickAliquotCount(event.target.value)}
                      placeholder="# Aliquots"
                    />
                    <input
                      value={quickLocation}
                      onChange={(event) => setQuickLocation(event.target.value)}
                      placeholder="Location"
                    />
                  </>
                ) : null}
                {quickRegistryKind === "Cryo-EM Grid" ? (
                  <>
                    <input
                      value={quickGridId}
                      onChange={(event) => setQuickGridId(event.target.value)}
                      placeholder="Grid ID"
                    />
                    <input
                      value={quickGridProject}
                      onChange={(event) => setQuickGridProject(event.target.value)}
                      placeholder="Project"
                    />
                    <input
                      value={quickGridType}
                      onChange={(event) => setQuickGridType(event.target.value)}
                      placeholder="Grid type"
                    />
                    <input
                      value={quickGridMaterial}
                      onChange={(event) => setQuickGridMaterial(event.target.value)}
                      placeholder="Material"
                    />
                    <input
                      value={quickGridMeshSize}
                      onChange={(event) => setQuickGridMeshSize(event.target.value)}
                      placeholder="Mesh size"
                    />
                    <input
                      value={quickGridHoleSize}
                      onChange={(event) => setQuickGridHoleSize(event.target.value)}
                      placeholder="Hole size"
                    />
                    <input
                      value={quickGridThickness}
                      onChange={(event) => setQuickGridThickness(event.target.value)}
                      placeholder="Thickness"
                    />
                    <input
                      value={quickGridLotNumber}
                      onChange={(event) => setQuickGridLotNumber(event.target.value)}
                      placeholder="Lot number"
                    />
                    <input
                      value={quickGridStatus}
                      onChange={(event) => setQuickGridStatus(event.target.value)}
                      placeholder="Status"
                    />
                    <input
                      value={quickGridStorageLocation}
                      onChange={(event) => setQuickGridStorageLocation(event.target.value)}
                      placeholder="Storage location"
                    />
                    <select value={quickSampleRefId} onChange={(event) => setQuickSampleRefId(event.target.value)}>
                      <option value="">Sample (Protein prep)</option>
                      {proteinPrepOptions.map((sample) => (
                        <option key={sample.id} value={sample.id}>
                          {sample.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={quickSampleConcentration}
                      onChange={(event) => setQuickSampleConcentration(event.target.value)}
                      placeholder="Sample concentration"
                    />
                    <input
                      value={quickSampleBuffer}
                      onChange={(event) => setQuickSampleBuffer(event.target.value)}
                      placeholder="Sample buffer"
                    />
                    <input
                      value={quickSampleAdditives}
                      onChange={(event) => setQuickSampleAdditives(event.target.value)}
                      placeholder="Sample additives"
                    />
                    <input
                      value={quickAppliedVolumeUl}
                      onChange={(event) => setQuickAppliedVolumeUl(event.target.value)}
                      placeholder="Applied volume (uL)"
                    />
                    <input
                      value={quickBlotTimeS}
                      onChange={(event) => setQuickBlotTimeS(event.target.value)}
                      placeholder="Blot time (s)"
                    />
                    <input
                      value={quickBlotForce}
                      onChange={(event) => setQuickBlotForce(event.target.value)}
                      placeholder="Blot force"
                    />
                    <input
                      value={quickHumidityPercent}
                      onChange={(event) => setQuickHumidityPercent(event.target.value)}
                      placeholder="Humidity (%)"
                    />
                    <input
                      value={quickTemperatureC}
                      onChange={(event) => setQuickTemperatureC(event.target.value)}
                      placeholder="Temperature (C)"
                    />
                    <input
                      value={quickPlungeMedium}
                      onChange={(event) => setQuickPlungeMedium(event.target.value)}
                      placeholder="Plunge medium"
                    />
                    <input
                      value={quickGlowDischarge}
                      onChange={(event) => setQuickGlowDischarge(event.target.value)}
                      placeholder="Glow discharge"
                    />
                    <input
                      value={quickIceQuality}
                      onChange={(event) => setQuickIceQuality(event.target.value)}
                      placeholder="Ice quality"
                    />
                    <input
                      value={quickMicroscope}
                      onChange={(event) => setQuickMicroscope(event.target.value)}
                      placeholder="Microscope"
                    />
                    <input
                      value={quickSessionId}
                      onChange={(event) => setQuickSessionId(event.target.value)}
                      placeholder="Session ID"
                    />
                    <input
                      value={quickMagnification}
                      onChange={(event) => setQuickMagnification(event.target.value)}
                      placeholder="Magnification"
                    />
                    <input
                      value={quickPixelSizeA}
                      onChange={(event) => setQuickPixelSizeA(event.target.value)}
                      placeholder="Pixel size (A)"
                    />
                    <input
                      value={quickDefocusRange}
                      onChange={(event) => setQuickDefocusRange(event.target.value)}
                      placeholder="Defocus range"
                    />
                    <input
                      value={quickDoseEPerA2}
                      onChange={(event) => setQuickDoseEPerA2(event.target.value)}
                      placeholder="Dose (e-/A^2)"
                    />
                    <input
                      value={quickMoviesCollected}
                      onChange={(event) => setQuickMoviesCollected(event.target.value)}
                      placeholder="Movies collected"
                    />
                    <textarea
                      value={quickScreeningNotes}
                      onChange={(event) => setQuickScreeningNotes(event.target.value)}
                      rows={2}
                      placeholder="Screening notes"
                    />
                    <textarea
                      value={quickBestAreas}
                      onChange={(event) => setQuickBestAreas(event.target.value)}
                      rows={2}
                      placeholder="Best areas"
                    />
                    <textarea
                      value={quickIssues}
                      onChange={(event) => setQuickIssues(event.target.value)}
                      rows={2}
                      placeholder="Issues"
                    />
                    <textarea
                      value={quickLinkedDatasets}
                      onChange={(event) => setQuickLinkedDatasets(event.target.value)}
                      rows={2}
                      placeholder="Linked datasets"
                    />
                    <textarea
                      value={quickLinkedReports}
                      onChange={(event) => setQuickLinkedReports(event.target.value)}
                      rows={2}
                      placeholder="Linked reports"
                    />
                  </>
                ) : null}
                <textarea
                  value={quickRegistryDescription}
                  onChange={(event) => setQuickRegistryDescription(event.target.value)}
                  rows={3}
                  placeholder="Description (optional)"
                />
                <button className="primary" type="button" onClick={handleQuickRegistryCreate} disabled={readOnly}>
                  Create + insert
                </button>
                {quickRegistryStatus ? <p className="status">{quickRegistryStatus}</p> : null}
              </div>
            </div>
          </div>
        ) : null}
        <WidgetRegistryModal
          open={Boolean(pendingWidgetType)}
          widgetType={pendingWidgetType}
          registryItems={registryItems}
          status={null}
          onClose={() => setPendingWidgetType(null)}
          onSelect={handleWidgetRegistrySelect}
        />
        {pillOpen && pillItem ? (
          <div className="pill-overlay-backdrop" onClick={() => setPillOpen(false)}>
            <div className="pill-overlay" onClick={(event) => event.stopPropagation()}>
              <div className="pill-overlay-header">
                <div>
                  <h4>{pillItem.name}</h4>
                  <p>{pillItem.kind}</p>
                </div>
                <button className="ghost" type="button" onClick={() => setPillOpen(false)}>
                  Close
                </button>
              </div>
              <div className="pill-overlay-body">
              {pillItem.kind === "Plasmid" && pillItem.metadata ? (
                <>
                  <div>
                    <span>Insert</span>
                    <strong>{pillItem.metadata.insert || "—"}</strong>
                  </div>
                  <div>
                    <span>Backbone</span>
                    <strong>{pillItem.metadata.backbone || "—"}</strong>
                  </div>
                  <div>
                    <span>Resistance</span>
                    <strong>{pillItem.metadata.resistance || "—"}</strong>
                  </div>
                  <div>
                    <span>Status</span>
                    <strong>{pillItem.metadata.status || "—"}</strong>
                  </div>
                  <div>
                    <span>Location</span>
                    <strong>{pillItem.metadata.location || "—"}</strong>
                  </div>
                  <div>
                    <span>Primers</span>
                    <strong>{pillItem.metadata.primers || "—"}</strong>
                  </div>
                  <div>
                    <span>Concentration</span>
                    <strong>
                      {pillItem.metadata.concentrationNgUl != null
                        ? `${pillItem.metadata.concentrationNgUl} ng/uL`
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Sequenced?</span>
                    <strong>{pillItem.metadata.sequenced ? "Yes" : "No"}</strong>
                  </div>
                  <div>
                    <span>Sequence (AA)</span>
                    <strong>{pillItem.metadata.sequenceAA || "—"}</strong>
                  </div>
                  <div>
                    <span>Comments</span>
                    <strong>{pillItem.metadata.comments || "—"}</strong>
                  </div>
                </>
              ) : null}
              {pillItem.kind === "Protein preparation" && pillItem.metadata ? (
                <>
                  <div>
                    <span>Aliquot label</span>
                    <strong>{pillItem.metadata.aliquotLabel || "—"}</strong>
                  </div>
                  <div>
                    <span>Concentration (mg/mL)</span>
                    <strong>
                      {pillItem.metadata.concentrationMgMl != null
                        ? `${pillItem.metadata.concentrationMgMl} mg/mL`
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Concentration (uM)</span>
                    <strong>
                      {pillItem.metadata.concentrationUm != null
                        ? `${pillItem.metadata.concentrationUm} uM`
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>A260/A280</span>
                    <strong>{pillItem.metadata.a260a280 ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Molecular weight (Da)</span>
                    <strong>{pillItem.metadata.molecularWeightDa ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Molar extinction coeff</span>
                    <strong>{pillItem.metadata.molarExtinctionCoeff ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Storage buffer</span>
                    <strong>{pillItem.metadata.storageBuffer || "—"}</strong>
                  </div>
                  <div>
                    <span>Aliquot size</span>
                    <strong>
                      {pillItem.metadata.aliquotSizeUl != null
                        ? `${pillItem.metadata.aliquotSizeUl} uL`
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Plasmid</span>
                    <strong>
                      {pillItem.metadata.plasmidRefId
                        ? (() => {
                            const linked = registryItems.find((item) => item.id === pillItem.metadata?.plasmidRefId);
                            if (!linked) return `#${pillItem.metadata.plasmidRefId}`;
                            return linked.metadata?.plasmidId
                              ? `${linked.name} (${linked.metadata.plasmidId})`
                              : linked.name;
                          })()
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Expression system</span>
                    <strong>{pillItem.metadata.expressionSystem || "—"}</strong>
                  </div>
                  <div>
                    <span>Species</span>
                    <strong>{pillItem.metadata.species || "—"}</strong>
                  </div>
                  <div>
                    <span>Available</span>
                    <strong>{pillItem.metadata.available ? "Yes" : "No"}</strong>
                  </div>
                  <div>
                    <span>Prepped by</span>
                    <strong>{pillItem.metadata.preppedBy || "—"}</strong>
                  </div>
                  <div>
                    <span>Prepped on</span>
                    <strong>{pillItem.metadata.preppedOn || "—"}</strong>
                  </div>
                  <div>
                    <span># Aliquots</span>
                    <strong>{pillItem.metadata.aliquotCount ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Location</span>
                    <strong>{pillItem.metadata.location || "—"}</strong>
                  </div>
                </>
              ) : null}
              {pillItem.kind === "Expression" && pillItem.metadata ? (
                <>
                  <div>
                    <span>Plasmid</span>
                    <strong>
                      {pillItem.metadata.expressionPlasmidRefId
                        ? (() => {
                            const linked = registryItems.find(
                              (item) => item.id === pillItem.metadata?.expressionPlasmidRefId
                            );
                            if (!linked) return `#${pillItem.metadata.expressionPlasmidRefId}`;
                            return linked.metadata?.plasmidId
                              ? `${linked.name} (${linked.metadata.plasmidId})`
                              : linked.name;
                          })()
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Expression strain</span>
                    <strong>{pillItem.metadata.expressionStrain || "—"}</strong>
                  </div>
                  <div>
                    <span>Virus used</span>
                    <strong>
                      {pillItem.metadata.virusRefId
                        ? (() => {
                            const linked = registryItems.find((item) => item.id === pillItem.metadata?.virusRefId);
                            return linked ? linked.name : `#${pillItem.metadata.virusRefId}`;
                          })()
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Volume of virus used</span>
                    <strong>{pillItem.metadata.virusVolume ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Start date</span>
                    <strong>{pillItem.metadata.startDate || "—"}</strong>
                  </div>
                  <div>
                    <span>Harvest date</span>
                    <strong>{pillItem.metadata.harvestDate || "—"}</strong>
                  </div>
                  <div>
                    <span>Volume per flask (L)</span>
                    <strong>{pillItem.metadata.volumePerFlaskL ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Media</span>
                    <strong>{pillItem.metadata.media || "—"}</strong>
                  </div>
                  <div>
                    <span>Total volume (L)</span>
                    <strong>{pillItem.metadata.totalVolumeL ?? "—"}</strong>
                  </div>
                  <div>
                    <span>[IPTG] induction (mM)</span>
                    <strong>{pillItem.metadata.iptgMm ?? "—"}</strong>
                  </div>
                  <div>
                    <span>OD induction</span>
                    <strong>{pillItem.metadata.odInduction ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Temperature</span>
                    <strong>{pillItem.metadata.temperature ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Induction time</span>
                    <strong>{pillItem.metadata.inductionTime || "—"}</strong>
                  </div>
                  <div>
                    <span>Aliquot</span>
                    <strong>{pillItem.metadata.aliquot || "—"}</strong>
                  </div>
                  <div>
                    <span>YFP at harvest</span>
                    <strong>{pillItem.metadata.yfpAtHarvest || "—"}</strong>
                  </div>
                  <div>
                    <span>Purified</span>
                    <strong>{pillItem.metadata.purified ? "Yes" : "No"}</strong>
                  </div>
                  <div>
                    <span>Comment</span>
                    <strong>{pillItem.metadata.expressionComment || "—"}</strong>
                  </div>
                  <div>
                    <span>Location</span>
                    <strong>{pillItem.metadata.location || "—"}</strong>
                  </div>
                </>
              ) : null}
              {pillItem.kind === "Primers" && pillItem.metadata ? (
                <>
                  <div>
                    <span>ID</span>
                    <strong>{pillItem.metadata.primerId || "—"}</strong>
                  </div>
                  <div>
                    <span>Type</span>
                    <strong>{pillItem.metadata.primerType || "—"}</strong>
                  </div>
                  <div>
                    <span>Sequence</span>
                    <strong>{pillItem.metadata.primerSequence || "—"}</strong>
                  </div>
                  <div>
                    <span>Length</span>
                    <strong>{pillItem.metadata.primerLength ?? "—"}</strong>
                  </div>
                  <div>
                    <span>MW</span>
                    <strong>{pillItem.metadata.primerMw ?? "—"}</strong>
                  </div>
                  <div>
                    <span>GC content</span>
                    <strong>{pillItem.metadata.primerGcContent ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Melting T (°C)</span>
                    <strong>{pillItem.metadata.primerTm ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Company</span>
                    <strong>{pillItem.metadata.primerCompany || "—"}</strong>
                  </div>
                  <div>
                    <span>Purification</span>
                    <strong>{pillItem.metadata.primerPurification || "—"}</strong>
                  </div>
                  <div>
                    <span>Scale (µmol)</span>
                    <strong>{pillItem.metadata.primerScaleUmol ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Yield (µg)</span>
                    <strong>{pillItem.metadata.primerYieldUg ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Yield (nmol)</span>
                    <strong>{pillItem.metadata.primerYieldNmol ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Concentration (µM)</span>
                    <strong>{pillItem.metadata.primerConcentrationUm ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Concentration (ng/µL)</span>
                    <strong>{pillItem.metadata.primerConcentrationNgUl ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Comment</span>
                    <strong>{pillItem.metadata.primerComment || "—"}</strong>
                  </div>
                </>
              ) : null}
              {pillItem.kind === "Cryo-EM Grid" && pillItem.metadata ? (
                <>
                  <div>
                    <span>Grid ID</span>
                    <strong>{pillItem.metadata.gridId || "—"}</strong>
                  </div>
                  <div>
                    <span>Project</span>
                    <strong>{pillItem.metadata.gridProject || "—"}</strong>
                  </div>
                  <div>
                    <span>Type</span>
                    <strong>{pillItem.metadata.gridType || "—"}</strong>
                  </div>
                  <div>
                    <span>Material</span>
                    <strong>{pillItem.metadata.gridMaterial || "—"}</strong>
                  </div>
                  <div>
                    <span>Mesh size</span>
                    <strong>{pillItem.metadata.gridMeshSize || "—"}</strong>
                  </div>
                  <div>
                    <span>Hole size</span>
                    <strong>{pillItem.metadata.gridHoleSize || "—"}</strong>
                  </div>
                  <div>
                    <span>Thickness</span>
                    <strong>{pillItem.metadata.gridThickness || "—"}</strong>
                  </div>
                  <div>
                    <span>Lot number</span>
                    <strong>{pillItem.metadata.gridLotNumber || "—"}</strong>
                  </div>
                  <div>
                    <span>Status</span>
                    <strong>{pillItem.metadata.gridStatus || "—"}</strong>
                  </div>
                  <div>
                    <span>Storage location</span>
                    <strong>{pillItem.metadata.gridStorageLocation || "—"}</strong>
                  </div>
                  <div>
                    <span>Sample</span>
                    <strong>
                      {pillItem.metadata.sampleRefId
                        ? (() => {
                            const linked = registryItems.find((item) => item.id === pillItem.metadata?.sampleRefId);
                            return linked ? linked.name : `#${pillItem.metadata.sampleRefId}`;
                          })()
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Sample concentration</span>
                    <strong>{pillItem.metadata.sampleConcentration || "—"}</strong>
                  </div>
                  <div>
                    <span>Sample buffer</span>
                    <strong>{pillItem.metadata.sampleBuffer || "—"}</strong>
                  </div>
                  <div>
                    <span>Sample additives</span>
                    <strong>{pillItem.metadata.sampleAdditives || "—"}</strong>
                  </div>
                  <div>
                    <span>Applied volume</span>
                    <strong>
                      {pillItem.metadata.appliedVolumeUl != null
                        ? `${pillItem.metadata.appliedVolumeUl} uL`
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Blot time</span>
                    <strong>{pillItem.metadata.blotTimeS != null ? `${pillItem.metadata.blotTimeS} s` : "—"}</strong>
                  </div>
                  <div>
                    <span>Blot force</span>
                    <strong>{pillItem.metadata.blotForce || "—"}</strong>
                  </div>
                  <div>
                    <span>Humidity</span>
                    <strong>
                      {pillItem.metadata.humidityPercent != null ? `${pillItem.metadata.humidityPercent}%` : "—"}
                    </strong>
                  </div>
                  <div>
                    <span>Temperature</span>
                    <strong>{pillItem.metadata.temperatureC != null ? `${pillItem.metadata.temperatureC} C` : "—"}</strong>
                  </div>
                  <div>
                    <span>Plunge medium</span>
                    <strong>{pillItem.metadata.plungeMedium || "—"}</strong>
                  </div>
                  <div>
                    <span>Glow discharge</span>
                    <strong>{pillItem.metadata.glowDischarge || "—"}</strong>
                  </div>
                  <div>
                    <span>Ice quality</span>
                    <strong>{pillItem.metadata.iceQuality || "—"}</strong>
                  </div>
                  <div>
                    <span>Microscope</span>
                    <strong>{pillItem.metadata.microscope || "—"}</strong>
                  </div>
                  <div>
                    <span>Session ID</span>
                    <strong>{pillItem.metadata.sessionId || "—"}</strong>
                  </div>
                  <div>
                    <span>Magnification</span>
                    <strong>{pillItem.metadata.magnification ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Pixel size</span>
                    <strong>{pillItem.metadata.pixelSizeA != null ? `${pillItem.metadata.pixelSizeA} A` : "—"}</strong>
                  </div>
                  <div>
                    <span>Defocus range</span>
                    <strong>{pillItem.metadata.defocusRange || "—"}</strong>
                  </div>
                  <div>
                    <span>Dose</span>
                    <strong>{pillItem.metadata.doseEPerA2 != null ? `${pillItem.metadata.doseEPerA2} e-/A^2` : "—"}</strong>
                  </div>
                  <div>
                    <span>Movies</span>
                    <strong>{pillItem.metadata.moviesCollected ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Screening notes</span>
                    <strong>{pillItem.metadata.screeningNotes || "—"}</strong>
                  </div>
                  <div>
                    <span>Best areas</span>
                    <strong>{pillItem.metadata.bestAreas || "—"}</strong>
                  </div>
                  <div>
                    <span>Issues</span>
                    <strong>{pillItem.metadata.issues || "—"}</strong>
                  </div>
                  <div>
                    <span>Linked datasets</span>
                    <strong>{pillItem.metadata.linkedDatasets || "—"}</strong>
                  </div>
                  <div>
                    <span>Linked reports</span>
                    <strong>{pillItem.metadata.linkedReports || "—"}</strong>
                  </div>
                </>
              ) : null}
              {pillItem.kind !== "Plasmid" &&
              pillItem.kind !== "Protein preparation" &&
              pillItem.kind !== "Expression" &&
              pillItem.kind !== "Primers" &&
              pillItem.kind !== "Cryo-EM Grid" ? (
                <div>
                  <span>Description</span>
                  <strong>{pillItem.description || "No description"}</strong>
                </div>
              ) : null}
                <a href={`#registry-${pillItem.id}`} className="pill-overlay-link">
                  Open in registry
                </a>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type CellInfo = {
  pos: number;
  rowIndex: number;
  colIndex: number;
  node: any;
  formula: string | null;
};

function getSelectedCell(editor: any) {
  const { $from } = editor.state.selection;
  const cell = findParentNodeClosestToPos($from, (node) =>
    ["tableCell", "tableHeader"].includes(node.type.name)
  );
  if (!cell) return null;
  const table = findParentNodeClosestToPos($from, (node) => node.type.name === "table");
  return {
    pos: cell.pos,
    node: cell.node,
    tablePos: table?.pos ?? null
  };
}

function recalculateTables(
  editor: any,
  registryItems: RegistryItem[],
  targetTablePos?: number | null,
  overrides?: Map<number, string>
) {
  const { doc } = editor.state;
  const tables: { pos: number; node: any }[] = [];
  doc.descendants((node: any, pos: number) => {
    if (node.type.name === "table") {
      if (targetTablePos == null || pos === targetTablePos) {
        tables.push({ pos, node });
      }
      return false;
    }
    return true;
  });

  if (tables.length === 0) return;

  let tr = editor.state.tr;

  tables.forEach((table) => {
    const cells: CellInfo[] = [];
    table.node.forEach((rowNode: any, rowOffset: number, rowIndex: number) => {
      if (rowNode.type.name !== "tableRow") return;
      rowNode.forEach((cellNode: any, cellOffset: number, colIndex: number) => {
        const cellPos = table.pos + rowOffset + cellOffset + 2;
        const existingFormula = cellNode.attrs.formula as string | null;
        const overrideFormula = overrides?.get(cellPos) ?? null;
        let formula = overrideFormula ?? existingFormula;
        if (!formula) {
          const text = cellNode.textContent?.trim() ?? "";
          if (text.startsWith("=")) {
            formula = text;
          }
        }
        cells.push({ pos: cellPos, rowIndex, colIndex, node: cellNode, formula });
      });
    });

    if (cells.length === 0) return;
    const cellMap = new Map<string, CellInfo>();
    cells.forEach((cell) => {
      cellMap.set(`${cell.rowIndex}:${cell.colIndex}`, cell);
    });

    const memo = new Map<string, number>();
    const inStack = new Set<string>();

    const getCellValue = (row: number, col: number): number => {
      const key = `${row}:${col}`;
      if (memo.has(key)) return memo.get(key)!;
      const cell = cellMap.get(key);
      if (!cell) return 0;
      if (inStack.has(key)) return 0;
      inStack.add(key);
      let value = 0;
      if (cell.formula) {
        const evaluated = evaluateFormula(cell.formula, getCellValue);
        value = evaluated ?? 0;
      } else if (cell.node.attrs.registryRef) {
        const registryValue = getRegistryNumericValue(cell.node.attrs.registryRef, registryItems);
        value = registryValue ?? 0;
      } else {
        const inlineValue = getInlineRegistryNumeric(cell.node);
        if (inlineValue != null) {
          value = inlineValue;
        } else {
          const numeric = Number.parseFloat(cell.node.textContent ?? "");
          value = Number.isFinite(numeric) ? numeric : 0;
        }
      }
      inStack.delete(key);
      memo.set(key, value);
      return value;
    };

    cells.forEach((cell) => {
      if (!cell.formula) return;
      const evaluated = evaluateFormula(cell.formula, getCellValue);
      const displayValue = evaluated == null ? "ERR" : String(evaluated);
      const mappedPos = tr.mapping.map(cell.pos);
      const attrs = { ...cell.node.attrs, formula: cell.formula };
      tr = tr.setNodeMarkup(mappedPos, undefined, attrs);
      const paragraph = editor.schema.nodes.paragraph.create(
        null,
        editor.schema.text(displayValue)
      );
      tr = tr.replaceWith(mappedPos + 1, mappedPos + cell.node.nodeSize - 1, paragraph);
    });
  });

  if (tr.docChanged) {
    editor.view.dispatch(tr);
  }
}

function columnLabel(index: number) {
  let result = "";
  let value = index;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function getRegistryNumericValue(registryRef: string, registryItems: RegistryItem[]) {
  try {
    const parsed = JSON.parse(registryRef) as { itemId: number; field: string };
    const item = registryItems.find((candidate) => candidate.id === parsed.itemId);
    if (!item) return null;
    const meta = item.metadata ?? {};
    let raw: string | number | null = null;
    switch (parsed.field) {
      case "name":
      case "kind":
      case "description":
        raw = null;
        break;
      case "plasmidId":
        raw = meta.plasmidId ?? null;
        break;
      case "concentrationNgUl":
        raw = meta.concentrationNgUl ?? null;
        break;
      case "concentrationMgMl":
        raw = meta.concentrationMgMl ?? null;
        break;
      case "concentrationUm":
        raw = meta.concentrationUm ?? null;
        break;
      case "a260a280":
        raw = meta.a260a280 ?? null;
        break;
      case "aliquotSizeUl":
        raw = meta.aliquotSizeUl ?? null;
        break;
      case "insert":
        raw = meta.insert ?? null;
        break;
      case "backbone":
        raw = meta.backbone ?? null;
        break;
      case "resistance":
        raw = meta.resistance ?? null;
        break;
      case "status":
        raw = meta.status ?? null;
        break;
      case "location":
        raw = meta.location ?? null;
        break;
      case "primers":
        raw = meta.primers ?? null;
        break;
      case "sequenced":
        raw = meta.sequenced ? 1 : 0;
        break;
      case "sequenceAA":
        raw = meta.sequenceAA ?? null;
        break;
      case "comments":
        raw = meta.comments ?? null;
        break;
      case "aliquotCount":
        raw = meta.aliquotCount ?? null;
        break;
      case "virusVolume":
        raw = meta.virusVolume ?? null;
        break;
      case "volumePerFlaskL":
        raw = meta.volumePerFlaskL ?? null;
        break;
      case "totalVolumeL":
        raw = meta.totalVolumeL ?? null;
        break;
      case "iptgMm":
        raw = meta.iptgMm ?? null;
        break;
      case "odInduction":
        raw = meta.odInduction ?? null;
        break;
      case "temperature":
        raw = meta.temperature ?? null;
        break;
      case "primerLength":
        raw = meta.primerLength ?? null;
        break;
      case "primerMw":
        raw = meta.primerMw ?? null;
        break;
      case "primerGcContent":
        raw = meta.primerGcContent ?? null;
        break;
      case "primerTm":
        raw = meta.primerTm ?? null;
        break;
      case "primerScaleUmol":
        raw = meta.primerScaleUmol ?? null;
        break;
      case "primerYieldUg":
        raw = meta.primerYieldUg ?? null;
        break;
      case "primerYieldNmol":
        raw = meta.primerYieldNmol ?? null;
        break;
      case "primerConcentrationUm":
        raw = meta.primerConcentrationUm ?? null;
        break;
      case "primerConcentrationNgUl":
        raw = meta.primerConcentrationNgUl ?? null;
        break;
      case "appliedVolumeUl":
        raw = meta.appliedVolumeUl ?? null;
        break;
      case "blotTimeS":
        raw = meta.blotTimeS ?? null;
        break;
      case "humidityPercent":
        raw = meta.humidityPercent ?? null;
        break;
      case "temperatureC":
        raw = meta.temperatureC ?? null;
        break;
      case "magnification":
        raw = meta.magnification ?? null;
        break;
      case "pixelSizeA":
        raw = meta.pixelSizeA ?? null;
        break;
      case "doseEPerA2":
        raw = meta.doseEPerA2 ?? null;
        break;
      case "moviesCollected":
        raw = meta.moviesCollected ?? null;
        break;
      default:
        raw = null;
        break;
    }
    if (raw == null) return null;
    const numeric = Number.parseFloat(String(raw));
    return Number.isFinite(numeric) ? numeric : null;
  } catch {
    return null;
  }
}

function getInlineRegistryNumeric(cellNode: any) {
  let numeric: number | null = null;
  cellNode.descendants((node: any) => {
    if (node.type?.name === "registryReference") {
      const raw = node.attrs.numericValue;
      if (raw != null) {
        const parsed = Number.parseFloat(String(raw));
        if (Number.isFinite(parsed)) {
          numeric = parsed;
          return false;
        }
      }
    }
    return true;
  });
  return numeric;
}

function evaluateFormula(formula: string, getCellValue: (row: number, col: number) => number) {
  const raw = formula.trim().replace(/^=/, "");
  if (!raw) return null;
  let expr = raw.replace(/SUM\(([^)]+)\)/gi, (_match, range) => {
    const values = expandRange(range, getCellValue);
    const sum = values.reduce((acc, value) => acc + value, 0);
    return String(sum);
  });

  expr = expr.replace(/AVG\(([^)]+)\)/gi, (_match, range) => {
    const values = expandRange(range, getCellValue);
    if (values.length === 0) return "0";
    const avg = values.reduce((acc, value) => acc + value, 0) / values.length;
    return String(avg);
  });

  expr = expr.replace(/\b([A-Z]+)(\d+)\b/g, (_match, col, row) => {
    const colIndex = columnToIndex(col);
    const rowIndex = Number(row) - 1;
    return String(getCellValue(rowIndex, colIndex));
  });

  if (!/^[0-9+\-*/().\s]+$/.test(expr)) return null;
  try {
    const value = Function(`"use strict"; return (${expr})`)();
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function expandRange(range: string, getCellValue: (row: number, col: number) => number) {
  const parts = range.split(":").map((part) => part.trim());
  if (parts.length !== 2) return [];
  const start = parseCellRef(parts[0]);
  const end = parseCellRef(parts[1]);
  if (!start || !end) return [];
  const rows = [start.row, end.row].sort((a, b) => a - b);
  const cols = [start.col, end.col].sort((a, b) => a - b);
  const values: number[] = [];
  for (let row = rows[0]; row <= rows[1]; row += 1) {
    for (let col = cols[0]; col <= cols[1]; col += 1) {
      values.push(getCellValue(row, col));
    }
  }
  return values;
}

function parseCellRef(value: string) {
  const match = value.match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  return {
    col: columnToIndex(match[1]),
    row: Number(match[2]) - 1
  };
}

function columnToIndex(value: string) {
  return value
    .split("")
    .reduce((acc, char) => acc * 26 + (char.charCodeAt(0) - 64), 0) - 1;
}
