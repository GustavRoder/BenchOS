import { useEffect, useState, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { fetchAuthenticatedBlob, getApiBaseUrl, toApiUrl } from "../api";

type ChatMarkdownProps = {
  content: string;
  isUser: boolean;
};

type CodeProps = ComponentPropsWithoutRef<"code"> & {
  inline?: boolean;
};

type ImageProps = ComponentPropsWithoutRef<"img">;

const LONG_CODE_BLOCK_MIN_LENGTH = 100;
const AUTHENTICATED_CHAT_FILE_PATH = /^\/api\/(?:entries|registry)\/\d+\/attachments\/\d+\/download(?:\?.*)?$/i;
const API_ORIGIN = new URL(getApiBaseUrl()).origin;

function normalizeChatResourcePath(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed, `${getApiBaseUrl()}/`);
    if (url.origin !== API_ORIGIN) {
      return null;
    }
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

function isAuthenticatedChatFilePath(value: string) {
  const normalized = normalizeChatResourcePath(value);
  return normalized ? AUTHENTICATED_CHAT_FILE_PATH.test(normalized) : false;
}

function AuthenticatedChatImage({ src, alt }: { src: string; alt: string }) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let nextObjectUrl: string | null = null;
    setObjectUrl(null);
    setError(null);

    fetchAuthenticatedBlob(src)
      .then((blob) => {
        if (!active) return;
        nextObjectUrl = URL.createObjectURL(blob);
        setObjectUrl(nextObjectUrl);
      })
      .catch((loadError) => {
        if (!active) return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load image.");
      });

    return () => {
      active = false;
      if (nextObjectUrl) {
        URL.revokeObjectURL(nextObjectUrl);
      }
    };
  }, [src]);

  if (error) {
    return <span className="chat-markdown-image-error">{error}</span>;
  }

  if (!objectUrl) {
    return <span className="chat-markdown-image-loading">Loading image...</span>;
  }

  return <img className="chat-markdown-image" src={objectUrl} alt={alt} loading="lazy" />;
}

function AuthenticatedChatLink({ href, children }: { href: string; children: ReactNode }) {
  const handleClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    try {
      const blob = await fetchAuthenticatedBlob(href);
      const objectUrl = URL.createObjectURL(blob);
      window.open(objectUrl, "_blank", "noopener,noreferrer");
      window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 60_000);
    } catch {
      window.open(toApiUrl(href), "_blank", "noopener,noreferrer");
    }
  };

  return (
    <a href={toApiUrl(href)} onClick={handleClick}>
      {children}
    </a>
  );
}

function normalizeMarkdownContent(content: string) {
  return content
    .replace(/\r\n/g, "\n")
    .replace(/\u2028|\u2029/g, "\n")
    .replace(/[ \t]{2,}\n/g, "\n")
    .trimEnd();
}

export default function ChatMarkdown({ content, isUser }: ChatMarkdownProps) {
  const normalizedContent = normalizeMarkdownContent(content);
  if (isUser) {
    return <div className="chat-markdown chat-plain-text">{normalizedContent}</div>;
  }
  return (
    <div className="chat-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const safeHref = href ?? "#";
            if (isAuthenticatedChatFilePath(safeHref)) {
              return <AuthenticatedChatLink href={safeHref}>{children}</AuthenticatedChatLink>;
            }
            return (
              <a href={safeHref} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          img: ({ src, alt, ...props }: ImageProps) => {
            const safeSrc = src ?? "";
            if (isAuthenticatedChatFilePath(safeSrc)) {
              return <AuthenticatedChatImage src={safeSrc} alt={alt ?? "Chat image"} />;
            }
            return <img className="chat-markdown-image" src={safeSrc} alt={alt ?? ""} loading="lazy" {...props} />;
          },
          code: ({ inline, className, children, ...props }: CodeProps) => {
            const codeText = String(Array.isArray(children) ? children.join("") : children ?? "").replace(/\n$/, "");
            const renderAsBlock =
              !inline && (codeText.includes("\n") || codeText.length >= LONG_CODE_BLOCK_MIN_LENGTH);

            if (!renderAsBlock) {
              return (
                <code className={`chat-inline-code ${className ?? ""}`.trim()} {...props}>
                  {codeText}
                </code>
              );
            }

            return (
              <pre className="chat-code-block">
                <code className={className} {...props}>
                  {codeText}
                </code>
              </pre>
            );
          }
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
}
