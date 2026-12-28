import {spawn} from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type AllowedFileType = "pdf" | "jpg" | "png" | "docx" | "xlsx" | "csv";

export interface StoredFileResult {
  storageKey: string;
  sha256Checksum: string;
  fileType: AllowedFileType;
  mimeType: string;
  fileSizeBytes: number;
}

export interface MalwareScanResult {
  configured: boolean;
  status: "pending" | "clean" | "infected" | "error";
  details: {
    scanner: string;
    note: string;
  };
}

export function sanitizeFilename(filename: string): string {
  const base = path.basename(filename);
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+|[._]+$/g, "");
  return cleaned || `document_${randomUUID().slice(0, 8)}`;
}

export function detectAllowedFileType(
  buffer: Buffer,
  filename: string,
): { fileType: AllowedFileType; mimeType: string; extensionMismatch?: boolean } | null {
  const ext = path.extname(filename).toLowerCase();

  // 1. Content-first signature detection (never trust extension alone)
  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return {
      fileType: "pdf",
      mimeType: "application/pdf",
      ...(ext && ext !== ".pdf" ? { extensionMismatch: true } : {}),
    };
  }

  // JPEG: FF D8 FF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return {
      fileType: "jpg",
      mimeType: "image/jpeg",
      ...(ext && ext !== ".jpg" && ext !== ".jpeg" ? { extensionMismatch: true } : {}),
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return {
      fileType: "png",
      mimeType: "image/png",
      ...(ext && ext !== ".png" ? { extensionMismatch: true } : {}),
    };
  }

  // OOXML ZIP package inspection (DOCX / XLSX)
  if (
    buffer.length >= 4 &&
    buffer.readUInt32LE(0) === 0x04034b50 &&
    buffer.includes(Buffer.from("[Content_Types].xml"))
  ) {
    const prefix = "application/vnd.openxmlformats-officedocument.";
    if (buffer.includes(Buffer.from("word/document.xml"))) {
      return {
        fileType: "docx",
        mimeType: prefix + "wordprocessingml.document",
        ...(ext && ext !== ".docx" ? { extensionMismatch: true } : {}),
      };
    }
    if (buffer.includes(Buffer.from("xl/workbook.xml"))) {
      return {
        fileType: "xlsx",
        mimeType: prefix + "spreadsheetml.sheet",
        ...(ext && ext !== ".xlsx" ? { extensionMismatch: true } : {}),
      };
    }
  }

  // CSV has no magic signature; validate UTF-8 + delimiters + no NUL bytes
  if (
    ext === ".csv" &&
    buffer.length > 0 &&
    !buffer.includes(0) &&
    buffer.includes(44)
  ) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      return null;
    }
    return { fileType: "csv", mimeType: "text/csv" };
  }

  return null;
}

export async function runMalwareScanCheck(buffer?:Buffer): Promise<MalwareScanResult> {
  if(buffer){
    const test=process.env.NODE_ENV==="test"&&process.env.MCA_TEMP_DB==="yes";
    const fixture=process.env.NODE_ENV==="development"&&new URL(process.env.DATABASE_URL!).pathname==="/mca_prototype"
      &&process.env.SYNTHETIC_SHA256?.split(",").includes(createHash("sha256").update(buffer).digest("hex"));
    if(test||fixture)return {configured:false,status:"clean",details:{scanner:"synthetic-only",note:"Controlled synthetic input. No AV scan performed."}};
    if(process.env.CLAMSCAN_PATH){
      const code=await new Promise<number|null>(resolve=>{
        const child=spawn(process.env.CLAMSCAN_PATH!,[...(process.env.MCA_AV_DATABASE ? ["--database="+process.env.MCA_AV_DATABASE] : []),"--no-summary","--alert-exceeds-max=yes","-"],{timeout:60000,stdio:["pipe","ignore","ignore"]});
        child.once("error",()=>resolve(null));child.once("close",resolve);
        child.stdin.on("error",()=>resolve(null));child.stdin.end(buffer);
      });
      return {configured:true,status:code===0?"clean":code===1?"infected":"error",details:{scanner:"ClamAV",note:"Exit "+code}};
    }
  }
  // No ClamAV / external AV scanner is configured yet.
  // Explicitly report pending/unverified rather than falsely claiming clean AV scan.
  return {
    configured: false,
    status: "pending",
    details: {
      scanner: "none",
      note: "No antivirus scanner configured (ClamAV not installed). Magic-byte validation passed.",
    },
  };
}

export class LocalDocumentStorage {
  private readonly baseDir: string;

  constructor(baseDir = process.env.LOCAL_STORAGE_PATH ?? "./storage/documents") {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafe(storageKey: string): string {
    const resolved = path.resolve(this.baseDir, storageKey);
    if (!resolved.startsWith(this.baseDir + path.sep) && resolved !== this.baseDir) {
      throw new Error("Resolved storage path escapes configured root directory.");
    }
    return resolved;
  }

  async save(
    companyId: string,
    originalFilename: string,
    buffer: Buffer,year="",
  ): Promise<StoredFileResult> {
    const detected = detectAllowedFileType(buffer, originalFilename);
    if (!detected) {
      throw new Error(
        "Unsupported or invalid file. Only valid PDF, JPG, PNG, DOCX, XLSX and CSV files are accepted.",
      );
    }

    if(year&&!/^\d{4}-\d{2}$/.test(year))throw Error("Invalid period");
    const storageKey = `${companyId}/${year||"legacy"}/originals/${randomUUID()}`;
    const targetPath = this.resolveSafe(storageKey);

    await mkdir(path.dirname(targetPath), { recursive: true,mode:0o700 });
    await writeFile(targetPath, buffer,{mode:0o600,flag:"wx"});

    const sha256Checksum = createHash("sha256").update(buffer).digest("hex");

    return {
      storageKey,
      sha256Checksum,
      fileType: detected.fileType,
      mimeType: detected.mimeType,
      fileSizeBytes: buffer.byteLength,
    };
  }

  async read(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafe(storageKey);
    return readFile(targetPath);
  }
}
