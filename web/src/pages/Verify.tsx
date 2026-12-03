import { useParams } from "react-router-dom";
import { fmtDate, useApi } from "../api";
import { Logo } from "../components/Logo";
import { LanguageToggle } from "../i18n";

/** Public page reached by scanning a certificate's QR code. No sign-in. */
export function VerifyPage() {
  const { code } = useParams();
  const { data, error, loading } = useApi<any>(`/verify/${encodeURIComponent(code ?? "")}`);
  return (
    <div className="flex min-h-full items-start justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="rounded-md bg-brand-900 p-1.5"><Logo /></div>
            <div>
              <div className="font-semibold text-slate-900">RadReg</div>
              <div className="text-xs text-slate-500">Certificate verification</div>
            </div>
          </div>
          <LanguageToggle className="text-slate-600" />
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
          {loading ? <p className="text-sm text-slate-400">Checking…</p> : error ? (
            <div className="text-center">
              <div className="text-3xl text-red-600">✕</div>
              <p className="mt-2 font-semibold text-slate-900">Certificate not found</p>
              <p className="mt-1 text-sm text-slate-500">This code does not match any certificate in the national register.</p>
            </div>
          ) : (
            <>
              <div className={`mb-5 rounded-md px-4 py-3 text-center ${data.valid ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                <div className="text-2xl">{data.valid ? "✓" : "✕"}</div>
                <div className="font-semibold">{data.valid ? "Valid certificate" : "Not valid"}</div>
              </div>
              <dl className="space-y-2 text-sm">
                <Row k="Certificate No."><span data-no-translate className="font-mono">{data.ref_no}</span></Row>
                <Row k="Type">{data.type}</Row>
                <Row k="Holder"><span data-no-translate>{data.facility_name}</span></Row>
                <Row k="Practice">{data.practice}</Row>
                <Row k="Valid from">{fmtDate(data.valid_from)}</Row>
                <Row k="Valid until">{fmtDate(data.valid_until)}</Row>
                {data.replaced_by && <Row k="Replaced by"><span data-no-translate className="font-mono">{data.replaced_by}</span> ({fmtDate(data.replacement_starts)})</Row>}
              </dl>
            </>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-slate-400">Protecting people, the public, workers and the environment from radiation hazards.</p>
      </div>
    </div>
  );
}

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2"><dt className="text-slate-500">{k}</dt><dd className="text-end text-slate-900">{children}</dd></div>
);
