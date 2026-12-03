import { createHash } from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { pool, tx } from "../db";
import { h, HttpError } from "../http";

export const documentsRouter = Router();

const ENTITY_TABLES: Record<string, string> = {
  facility: "facilities",
  source: "sources",
  authorization: "authorizations",
  inspection: "inspections",
  enforcement: "enforcement_actions",
  worker: "workers",
  event: "radiological_events",
};

/** File types the admin can allow, with the leading bytes that identify each one. */
export const FILE_TYPES: Record<string, { mime: string; magic: number[][] }> = {
  pdf: { mime: "application/pdf", magic: [[0x25, 0x50, 0x44, 0x46]] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [[0x50, 0x4b, 0x03, 0x04]] },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [[0x50, 0x4b, 0x03, 0x04]] },
  jpg: { mime: "image/jpeg", magic: [[0xff, 0xd8, 0xff]] },
  png: { mime: "image/png", magic: [[0x89, 0x50, 0x4e, 0x47]] },
};

export async function uploadRules(): Promise<{ allowed_types: string[]; max_mb: number }> {
  const { rows } = await pool.query("select value from settings where key = 'uploads'");
  return rows[0]?.value ?? { allowed_types: ["pdf"], max_mb: 10 };
}

documentsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const { entity_type, entity_id } = z.object({ entity_type: z.string(), entity_id: z.string().uuid() }).parse(req.query);
    const { rows } = await pool.query(
      `select d.id, d.filename, d.extension, d.size_bytes, d.created_at, u.full_name as uploaded_by_name
       from documents d left join users u on u.id = d.uploaded_by
       where d.entity_type = $1 and d.entity_id = $2 order by d.created_at desc`,
      [entity_type, entity_id],
    );
    res.json(rows);
  }),
);

// Raw upload: the body is the file itself; metadata comes in the query string.
documentsRouter.post(
  "/",
  requirePermission("document:upload"),
  express.raw({ type: "*/*", limit: "100mb" }),
  h(async (req, res) => {
    const { entity_type, entity_id, filename } = z
      .object({ entity_type: z.string(), entity_id: z.string().uuid(), filename: z.string().trim().min(1).max(200) })
      .parse(req.query);
    const table = ENTITY_TABLES[entity_type];
    if (!table) throw new HttpError(400, "Documents cannot be attached to this kind of record.");
    const content = req.body as Buffer;
    if (!Buffer.isBuffer(content) || content.length === 0) throw new HttpError(400, "The file is empty.");

    const rules = await uploadRules();
    const extension = filename.toLowerCase().split(".").pop() === "jpeg" ? "jpg" : filename.toLowerCase().split(".").pop() ?? "";
    if (!rules.allowed_types.includes(extension) || !FILE_TYPES[extension]) {
      throw new HttpError(400, `This file type is not allowed. Allowed: ${rules.allowed_types.map((t) => t.toUpperCase()).join(", ")}.`);
    }
    if (content.length > rules.max_mb * 1024 * 1024) throw new HttpError(400, `The file is larger than the ${rules.max_mb} MB limit.`);
    // The content must really be what the extension claims (a renamed .exe is refused).
    const type = FILE_TYPES[extension];
    if (!type.magic.some((m) => m.every((b, i) => content[i] === b))) {
      throw new HttpError(400, `The file content does not match a .${extension} file.`);
    }

    const doc = await tx(async (db) => {
      const exists = await db.query(`select ref_no from ${table} where id = $1`, [entity_id]);
      if (!exists.rowCount) throw new HttpError(404, "The record to attach to was not found.");
      const sha256 = createHash("sha256").update(content).digest("hex");
      const { rows } = await db.query(
        `insert into documents (entity_type, entity_id, filename, extension, mime, size_bytes, sha256, content, uploaded_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id, filename, extension, size_bytes, sha256, created_at`,
        [entity_type, entity_id, filename, extension, type.mime, content.length, sha256, content, req.user!.id],
      );
      await audit(db, req, "create", "document", { id: entity_id, ref: exists.rows[0].ref_no }, undefined, { ...rows[0], attached_to: entity_type });
      return rows[0];
    });
    res.status(201).json(doc);
  }),
);

documentsRouter.get(
  "/:id",
  requireUser,
  h(async (req, res) => {
    z.string().uuid().parse(req.params.id);
    const { rows } = await pool.query("select filename, mime, content from documents where id = $1", [req.params.id]);
    if (!rows[0]) throw new HttpError(404, "Document not found.");
    res.setHeader("Content-Type", rows[0].mime);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].filename)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(rows[0].content);
  }),
);
