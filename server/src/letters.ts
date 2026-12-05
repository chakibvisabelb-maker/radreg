import PDFDocument from "pdfkit";
import { label } from "@radreg/shared";

const fmt = (d: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }) : "—";

/** Builds the authorization or rejection letter as a PDF buffer (stored, never regenerated in place). */
export function authorizationLetter(input: {
  a: any;
  kind: "authorization_letter" | "rejection_letter";
  sources: any[];
  workers: any[];
  reason: string | null;
}): Promise<Buffer> {
  const { a, kind, sources, workers, reason } = input;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 56, info: { Title: `${a.ref_no} letter` } });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.rect(0, 0, doc.page.width, 8).fill("#185a5e");
    doc.fillColor("#0e3537").fontSize(10).text("RADIATION PROTECTION — NATIONAL REGISTER OF RADIATION SOURCES", 56, 40);
    doc.moveDown(2).fontSize(10).fillColor("#555").text(`Reference: ${a.ref_no}`).text(`Date: ${fmt(new Date().toISOString().slice(0, 10))}`);
    doc.moveDown(1).fontSize(11).fillColor("#111").text(`To: ${a.facility_name} (${a.facility_ref})`);
    doc.moveDown(1.2).fontSize(16).text(kind === "authorization_letter" ? `Subject: ${a.type_name} — approval` : `Subject: ${a.type_name} — decision of refusal`);
    doc.moveDown(0.8).fontSize(11);
    if (kind === "authorization_letter") {
      doc.text(
        `We are pleased to inform you that your application ${a.ref_no} has been approved. ` +
          `This authorization is valid from ${fmt(a.valid_from)} to ${fmt(a.valid_until)}, subject to the terms below and to the applicable regulations.`,
        { align: "justify" },
      );
      if (a.practice) doc.moveDown(0.6).text(`Practice: ${a.practice}`);
      if (a.to_facility_name) doc.text(`Receiving facility: ${a.to_facility_name}${a.transfer_type ? ` (${a.transfer_type} transfer)` : ""}`);
      if (a.counterpart) doc.text(`Counterpart: ${a.counterpart}`);
      if (a.scope) doc.moveDown(0.6).text(`Scope: ${a.scope}`, { align: "justify" });
      doc.moveDown(0.6).fontSize(10).fillColor("#666").text("AUTHORIZATION TERMS").fontSize(11).fillColor("#111").text(a.conditions || "—", { align: "justify" });
      if (sources.length) {
        doc.moveDown(0.6).fontSize(10).fillColor("#666").text("ITEMS COVERED").fontSize(10).fillColor("#111");
        for (const s of sources) doc.text(`• ${s.ref_no}  ${s.nuclide ?? s.model ?? label(s.kind)}${s.serial_no ? `  s/n ${s.serial_no}` : ""}`);
      }
      if (workers.length) {
        doc.moveDown(0.6).fontSize(10).fillColor("#666").text("WORKERS COVERED").fontSize(10).fillColor("#111");
        for (const w of workers) doc.text(`• ${w.ref_no}  ${w.full_name}${w.occupation ? ` — ${w.occupation}` : ""}`);
      }
      doc.moveDown(0.8).fontSize(10).fillColor("#555").text("The authorization certificate with its verification QR code is issued separately.");
    } else {
      doc.text(`After review, your application ${a.ref_no} has not been approved.`, { align: "justify" });
      doc.moveDown(0.6).fontSize(10).fillColor("#666").text("REASON").fontSize(11).fillColor("#111").text(reason || "—", { align: "justify" });
      doc.moveDown(0.6).text("You may submit a new application once the reasons above have been addressed.", { align: "justify" });
    }
    doc.moveDown(2).fontSize(11).fillColor("#111").text(a.decided_by_name ?? "—").fontSize(10).fillColor("#555").text("Radiation Protection Department");
    doc.end();
  });
}
