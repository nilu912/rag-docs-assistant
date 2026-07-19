/**
 * Text chunking service.
 *
 * Splits a long text into segments of approximately `chunkSize` words with a
 * `chunkOverlap`-word sliding window so context is preserved across chunk
 * boundaries.
 */

const CHUNK_SIZE_WORDS = 500;
const CHUNK_OVERLAP_WORDS = 50;

export interface TextChunk {
  text: string;
  chunkIndex: number;
}

/**
 * Splits `text` into overlapping word-based chunks.
 *
 * Using words rather than characters keeps chunk sizes semantically stable
 * regardless of character encoding, and aligns better with LLM token counts.
 */
export function chunkText(
  text: string,
  chunkSize = CHUNK_SIZE_WORDS,
  overlap = CHUNK_OVERLAP_WORDS
): TextChunk[] {
  // Normalise whitespace — collapse runs of whitespace/newlines into single spaces
  const normalised = text.replace(/\s+/g, " ").trim();
  const words = normalised.split(" ");

  if (words.length === 0) return [];

  const chunks: TextChunk[] = [];
  let start = 0;
  let chunkIndex = 0;

  while (start < words.length) {
    const end = Math.min(start + chunkSize, words.length);
    const chunkWords = words.slice(start, end);
    chunks.push({
      text: chunkWords.join(" "),
      chunkIndex: chunkIndex++,
    });

    if (end === words.length) break;

    // Advance window, stepping back by `overlap` words to preserve context
    start = end - overlap;
  }

  return chunks;
}
