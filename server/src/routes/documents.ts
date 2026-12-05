import { createHash } from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import { audit } from "../audit";
import { requirePermission, requireUser } from "../auth";
import { pool, tx } from "../db";
import { h, HttpError } from "../http";
import { notify } from "../notify";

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

// File library: every document in the system, plus reference files uploaded straight to the library.
documentsRouter.get(
  "/library",
  requireUser,
  h(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const type = typeof req.query.entity_type === "string" && req.query.entity_type ? req.query.entity_type : null;
    const { rows } = await pool.query(
      `select d.id, d.entity_type, d.entity_id, d.filename, d.extension, d.size_bytes, d.created_at, d.title, d.category,
              d.requirement_key, d.review_status, u.full_name as uploaded_by_name,
              coalesce(f.ref_no, s.ref_no, a.ref_no, i.ref_no, e.ref_no, w.ref_no, ev.ref_no) as entity_ref
       from documents d left join users u on u.id = d.uploaded_by
       left join facilities f on d.entity_type = 'facility' and f.id = d.entity_id
       left join sources s on d.entity_type = 'source' and s.id = d.entity_id
       left join authorizations a on d.entity_type = 'authorization' and a.id = d.entity_id
       left join inspections i on d.entity_type = 'inspection' and i.id = d.entity_id
       left join enforcement_actions e on d.entity_type = 'enforcement' and e.id = d.entity_id
       left join workers w on d.entity_type = 'worker' and w.id = d.entity_id
       left join radiological_events ev on d.entity_type = 'event' and ev.id = d.entity_id
       where ($1 = '' or d.filename ilike '%' || $1 || '%' or d.title ilike '%' || $1 || '%' or d.category ilike '%' || $1 || '%')
         and ($2::text is null or d.entity_type = $2)
       order by d.created_at desc limit 500`,
      [q, type],
    );
    res.json(rows);
  }),
);

documentsRouter.get(
  "/",
  requireUser,
  h(async (req, res) => {
    const { entity_type, entity_id } = z.object({ entity_type: z.string(), entity_id: z.string().uuid() }).parse(req.query);
    const { rows } = await pool.query(
      `select d.id, d.filename, d.extension, d.size_bytes, d.created_at, d.requirement_key, d.review_status, d.review_note, u.full_name as uploaded_by_name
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
    const { entity_type, entity_id, filename, requirement_key, title, category } = z
      .object({
        entity_type: z.string(),
        entity_id: z.string().uuid().optional(),
        filename: z.string().trim().min(1).max(200),
        requirement_key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/).optional(),
        title: z.string().trim().max(300).optional(),
        category: z.string().trim().max(100).optional(),
      })
      .parse(req.query);
    const isLibrary = entity_type === "library";
    const table = ENTITY_TABLES[entity_type];
    if (!table && !isLibrary) throw new HttpError(400, "Documents cannot be attached to this kind of record.");
    if (!isLibrary && !entity_id) throw new HttpError(400, "entity_id is required.");
    if (requirement_key && entity_type !== "authorization") throw new HttpError(400, "Required documents belong to an application.");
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
      let ref: string | null = "library";
      if (!isLibrary) {
        const exists = await db.query(`select * from ${table} where id = $1`, [entity_id]);
        if (!exists.rowCount) throw new HttpError(404, "The record to attach to was not found.");
        ref = exists.rows[0].ref_no;
        if (requirement_key) {
          const a = exists.rows[0];
          const rt = (await db.query("select required_documents from request_types where key = $1", [a.auth_type])).rows[0];
          if (!rt.required_documents.some((d: { key: string }) => d.key === requirement_key)) throw new HttpError(400, "This document is not a requirement of the application type.");
          if (!["draft", "submitted", "under_review"].includes(a.status)) throw new HttpError(409, "Required documents can only be added before the decision.");
        }
      }
      const sha256 = createHash("sha256").update(content).digest("hex");
      const { rows } = await db.query(
        `insert into documents (entity_type, entity_id, filename, extension, mime, size_bytes, sha256, content, uploaded_by, requirement_key, title, category)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id, filename, extension, size_bytes, sha256, created_at, requirement_key, review_status`,
        [entity_type, isLibrary ? null : entity_id, filename, extension, type.mime, content.length, sha256, content, req.user!.id, requirement_key ?? null, title || null, category || null],
      );
      await audit(db, req, "create", "document", { id: entity_id ?? rows[0].id, ref }, undefined, { ...rows[0], attached_to: entity_type });
      if (entity_type === "authorization" && requirement_key) {
        await notify(db, req, { category: "validation", title: `${ref}: document uploaded for verification`, body: filename, entity_type, entity_id, ref });
      }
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
