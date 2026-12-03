import { useRef, useState } from "react";
import { ApiError, fmtDateTime, useApi } from "../api";
import { useSession } from "../session";
import { Button, Card, ErrorBox, Table } from "./ui";

const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Attached documents for one record. Allowed types and size come from the administrator's upload settings. */
export function DocumentsPanel({ entityType, entityId }: { entityType: string; entityId: string }) {
  const { can } = useSession();
  const { data, error, reload } = useApi<any[]>(`/documents?entity_type=${entityType}&entity_id=${entityId}`);
  const { data: rules } = useApi<{ allowed_types: string[]; max_mb: number }>("/settings/uploads");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setUploadError(null);
    try {
      const res = await fetch(`/api/documents?entity_type=${entityType}&entity_id=${entityId}&filename=${encodeURIComponent(file.name)}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.error ?? `Upload failed (${res.status}).`);
      reload();
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Card
      title="Documents"
      actions={
        can("document:upload") && (
          <>
            <input
              ref={input}
              type="file"
              className="hidden"
              accept={rules?.allowed_types.map((t) => `.${t}${t === "jpg" ? ",.jpeg" : ""}`).join(",")}
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
            />
            <Button disabled={busy} onClick={() => input.current?.click()}>
              {busy ? "Uploading…" : "Attach file"}
            </Button>
          </>
        )
      }
    >
      {rules && (
        <p className="mb-2 text-xs text-slate-500">
          Allowed: <span data-no-translate>{rules.allowed_types.map((t) => t.toUpperCase()).join(", ")}</span> · up to <span data-no-translate>{rules.max_mb} MB</span>
        </p>
      )}
      <ErrorBox message={error ?? uploadError} />
      <Table
        rows={data ?? []}
        empty="No documents attached."
        columns={[
          { header: "File", cell: (d: any) => <a data-no-translate className="text-brand-700 hover:underline" href={`/api/documents/${d.id}`}>{d.filename}</a> },
          { header: "Size", cell: (d: any) => <span data-no-translate>{fmtSize(d.size_bytes)}</span> },
          { header: "Uploaded", cell: (d: any) => <span data-no-translate>{fmtDateTime(d.created_at)} · {d.uploaded_by_name}</span> },
        ]}
      />
    </Card>
  );
}
