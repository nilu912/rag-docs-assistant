import fs from "fs/promises";
import path from "path";
import pdfParse from "pdf-parse";
import mammoth from "mammoth";
import * as XLSX from "xlsx";

export const SUPPORTED_EXTENSIONS = [
  ".pdf",
  ".txt",
  ".md",
  ".docx",
  ".csv",
  ".xlsx",
  ".xls",
  ".json",
] as const;

export function isSupportedDocument(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
}

/**
 * Extracts clean plain text from PDF, DOCX, XLSX/XLS, CSV, JSON, MD, and TXT files.
 */
export async function extractTextFromFile(
  filePath: string,
  mimetype: string,
  originalname: string
): Promise<string> {
  const ext = path.extname(originalname).toLowerCase();

  if (ext === ".pdf" || mimetype === "application/pdf") {
    const buffer = await fs.readFile(filePath);
    const data = await pdfParse(buffer);
    return data.text;
  }

  if (
    ext === ".docx" ||
    mimetype ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const buffer = await fs.readFile(filePath);
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    const buffer = await fs.readFile(filePath);
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sections: string[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;

      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
        blankrows: false,
      });

      const formattedRows = rows
        .map((row) =>
          row
            .map((cell) => String(cell ?? "").trim())
            .filter((cell) => cell.length > 0)
            .join(" | ")
        )
        .filter((line) => line.length > 0);

      if (formattedRows.length > 0) {
        const headerPrefix =
          workbook.SheetNames.length > 1 || ext !== ".csv"
            ? `Sheet: ${sheetName}\n`
            : "";
        sections.push(`${headerPrefix}${formattedRows.join("\n")}`);
      }
    }

    return sections.join("\n\n");
  }

  if (ext === ".json" || mimetype === "application/json") {
    const raw = await fs.readFile(filePath, "utf-8");
    try {
      const parsed = JSON.parse(raw) as unknown;
      return JSON.stringify(parsed, null, 2);
    } catch {
      return raw;
    }
  }

  // .txt, .md, and plain text fallbacks
  return fs.readFile(filePath, "utf-8");
}
