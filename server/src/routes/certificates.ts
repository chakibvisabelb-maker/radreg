import { Router } from "express";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { AUTH_TYPE_LABELS, effectiveStatus, isValidOn, label, type AuthType } from "@radreg/shared";
import { audit } from "../audit";
import { requireUser } from "../auth";
import { pool } from "../db";
import { h, HttpError, notFound, today } from "../http";

export const certificatesRouter = Router();
export const verifyRouter = Router();

/** Base URL printed in QR codes. Set PUBLIC_BASE_URL to the address people outside will use. */
const baseUrl = () => (process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:5173").replace(/\/$/, "");
export const verifyUrl = (code: string) => `${baseUrl()}/verify/${code}`;

const fmt = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }) : "—");

certificatesRouter.get(
  "/:id/certificate.pdf",
  requireUser,
  h(async (req, res) => {
    const { rows } = await pool.query(
      `select a.*, f.name as facility_name, f.ref_no as facility_ref, f.address, d.full_name as decided_by_name,
              (select c.valid_from from authorizations c where c.parent_id = a.id and c.status = 'approved' order by c.decided_at desc limit 1) as replacement_starts
       from authorizations a join facilities f on f.id = a.facility_id left join users d on d.id = a.decided_by
       where a.id = $1`,
      [req.params.id],
    );
    const a = rows[0];
    if (!a) throw notFound("Authorization");
    if (!a.verification_code) throw new HttpError(409, "A certificate is issued only once the authorization has been approved.");
    const sources = (
      await pool.query(
        `select s.ref_no, s.kind, s.nuclide, s.activity_tbq, s.serial_no, s.model from authorization_sources x
         join sources s on s.id = x.source_id where x.authorization_id = $1 order by s.ref_no`,
        [a.id],
      )
    ).rows;
    const url = verifyUrl(a.verification_code);
    const qr = await QRCode.toBuffer(url, { margin: 1, width: 240 });
    const status = effectiveStatus(a.status, a.valid_until, today());

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${a.ref_no}.pdf"`);
    const doc = new PDFDocument({ size: "A4", margin: 56, info: { Title: `Authorization ${a.ref_no}` } });
    doc.pipe(res);

    doc.rect(0, 0, doc.page.width, 8).fill("#185a5e");
    doc.fillColor("#0e3537").fontSize(10).text("RADIATION PROTECTION — NATIONAL REGISTER OF RADIATION SOURCES", 56, 40);
    doc.moveDown(1.5).fontSize(22).fillColor("#111").text(AUTH_TYPE_LABELS[a.auth_type as AuthType]);
    doc.fontSize(12).fillColor("#555").text(`Certificate No. ${a.ref_no}`);
    if (!isValidOn({ status: a.status, validFrom: a.valid_from, validUntil: a.valid_until, replacementStarts: a.replacement_starts }, today())) {
      doc.moveDown(0.5).fontSize(12).fillColor("#b91c1c").text(`STATUS: ${label(status).toUpperCase()} — this certificate is not currently valid.`);
    }
    doc.image(qr, doc.page.width - 56 - 110, 70, { width: 110 });

    doc.moveDown(1.5).fillColor("#111");
    const row = (k: string, v: string) => {
      doc.fontSize(9).fillColor("#666").text(k.toUpperCase());
      doc.fontSize(12).fillColor("#111").text(v || "—").moveDown(0.6);
    };
    row("Authorized facility", `${a.facility_name} (${a.facility_ref})`);
    if (a.address) row("Address", a.address);
    row("Practice", a.practice ?? "—");
    row("Valid", `${fmt(a.valid_from)} to ${fmt(a.valid_until)}`);
    row("Scope", a.scope ?? "—");
    row("Conditions", a.conditions ?? "—");

    if (sources.length) {
      doc.fontSize(9).fillColor("#666").text("SOURCES AND DEVICES COVERED");
      doc.fontSize(10).fillColor("#111");
      for (const s of sources) {
        const activity = s.activity_tbq != null ? ` — ${Number(s.activity_tbq).toPrecision(3)} TBq (reference)` : "";
        doc.text(`• ${s.ref_no}  ${s.nuclide ?? s.model ?? label(s.kind)}${s.serial_no ? `  s/n ${s.serial_no}` : ""}${activity}`);
      }
      doc.moveDown(0.8);
    }

    row("Decision", `${a.decided_by_name ?? "—"}, ${a.decided_at ? new Date(a.decided_at).toLocaleDateString("en-GB") : "—"}`);
    doc.moveDown(1).fontSize(9).fillColor("#555").text(`Verify this certificate by scanning the QR code or visiting: ${url}`, { width: 480 });
    doc.end();

    await audit(pool, req, "create", "certificate", { id: a.id, ref: a.ref_no }, undefined, { generated_for: req.user!.email });
  }),
);

// Public, no sign-in: returns only what a third party needs to check a certificate is genuine and valid.
verifyRouter.get(
  "/:code",
  h(async (req, res) => {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(req.params.code)) throw notFound("Certificate");
    const { rows } = await pool.query(
      `select a.ref_no, a.auth_type, a.status, a.valid_from, a.valid_until, a.practice, f.name as facility_name,
              (select c.ref_no from authorizations c where c.parent_id = a.id and c.status = 'approved' order by c.decided_at desc limit 1) as replaced_by,
              (select c.valid_from from authorizations c where c.parent_id = a.id and c.status = 'approved' order by c.decided_at desc limit 1) as replacement_starts
       from authorizations a join facilities f on f.id = a.facility_id where a.verification_code = $1`,
      [req.params.code],
    );
    const a = rows[0];
    if (!a) throw notFound("Certificate");
    const status = effectiveStatus(a.status, a.valid_until, today());
    res.json({
      ref_no: a.ref_no,
      type: AUTH_TYPE_LABELS[a.auth_type as AuthType],
      facility_name: a.facility_name,
      practice: a.practice,
      valid_from: a.valid_from,
      valid_until: a.valid_until,
      status,
      valid: isValidOn({ status: a.status, validFrom: a.valid_from, validUntil: a.valid_until, replacementStarts: a.replacement_starts }, today()),
      replacement_starts: a.replacement_starts,
      replaced_by: a.replaced_by,
      checked_at: new Date().toISOString(),
    });
  }),
);
