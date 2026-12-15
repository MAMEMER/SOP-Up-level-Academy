import "server-only";
import { createDecipheriv, createHash, privateDecrypt } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { ReviewedBank } from "./exam-import.ts";

// The repository is public. Keep the original off git and ship only the sealed bank.
// A local copy also works after key rotation. Pin both paths to the reviewed file.
export async function reviewedSource(): Promise<ReviewedBank> {
  let bytes: Buffer;
  try {
    bytes = await readFile(join(process.cwd(), "lib", "exam-pool-import-20261215.json"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const sealed = (await import("./exam-pool-import-20261215.sealed.json", { with: { type: "json" } })).default;
    const key = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!key) throw Error("exam_import_key_missing");
    const secret = privateDecrypt({ key, oaepHash: "sha256" }, Buffer.from(sealed.key, "base64"));
    const cipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(sealed.iv, "base64"));
    cipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    bytes = gunzipSync(Buffer.concat([cipher.update(Buffer.from(sealed.data, "base64")), cipher.final()]));
  }
  if (createHash("sha256").update(bytes).digest("hex") !== "2a6b791586c619dbeded617e7c5b5f020d8599728d9eb4a0b3d45d591188f551") {
    throw Error("exam_import_source_mismatch");
  }
  return JSON.parse(bytes.toString("utf8"));
}
