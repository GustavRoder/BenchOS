export function chunkSequence(sequence: string, lineLength = 80) {
  const normalizedLineLength = Math.max(1, Math.floor(lineLength));
  const lines: string[] = [];
  for (let index = 0; index < sequence.length; index += normalizedLineLength) {
    lines.push(sequence.slice(index, index + normalizedLineLength));
  }
  return lines;
}

export function buildFasta(header: string, sequence: string, lineLength = 80) {
  const safeHeader = header.trim() || "sequence";
  return `>${safeHeader}\n${chunkSequence(sequence, lineLength).join("\n")}\n`;
}

export function formatSequenceBlock(sequence: string, lineLength = 80) {
  return chunkSequence(sequence, lineLength).join("\n");
}

export function downloadTextFile(
  content: string,
  fileName: string,
  mimeType = "text/plain;charset=utf-8",
) {
  const file = new File([content], fileName, { type: mimeType });
  const objectUrl = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

export async function copyTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back for browsers or embedded views that expose the API but block writes.
    }
  }

  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.top = "0";
  textArea.style.left = "0";
  textArea.style.opacity = "0";
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();

  try {
    if (!document.execCommand("copy")) {
      throw new Error("Copy command was rejected.");
    }
  } finally {
    document.body.removeChild(textArea);
  }
}
