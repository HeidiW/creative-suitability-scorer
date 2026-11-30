"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import AdvertiserForm from "@/components/AdvertiserForm";
import { AdvertiserContext, ScoreResult } from "@/lib/types";
import { parseCsv, toCsv, ParsedCsv } from "@/lib/csv";
import {
  BatchItem,
  BATCH_TEMPLATE_CSV,
  buildBatchItems,
  ColumnMapping,
  CONTEXT_OUTPUT_HEADERS,
  MAX_BATCH_ROWS,
  resultsToCsv,
} from "@/lib/batch";

interface BatchScorerProps {
  context: AdvertiserContext;
  onContextChange: (ctx: AdvertiserContext) => void;
}

const CONCURRENCY = 3;
const RETRY_DELAYS_MS = [2000, 5000];

type Phase = "setup" | "running" | "done";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function scoreOne(item: BatchItem): Promise<{ result?: ScoreResult; error?: string }> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch("/api/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ advertiserContext: item.context, imageUrl: item.imageUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) return { result: data as unknown as ScoreResult };

      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return { error: data.error || `Request failed (${res.status})` };
    } catch {
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return { error: "Network error" };
    }
  }
}

export default function BatchScorer({ context, onContextChange }: BatchScorerProps) {
  const [phase, setPhase] = useState<Phase>("setup");
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const cancelRef = useRef(false);

  // While setting up, re-derive items whenever the CSV or the defaults change.
  const preview = useMemo(
    () => (parsed ? buildBatchItems(parsed, context) : null),
    [parsed, context]
  );

  const loadFile = useCallback((file: File) => {
    setParseError(null);
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setParseError("Please upload a .csv file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = String(e.target?.result ?? "");
        setParsed(parseCsv(text));
        setFileName(file.name);
      } catch {
        setParseError("Could not read that file as CSV.");
      }
    };
    reader.onerror = () => setParseError("Could not read that file.");
    reader.readAsText(file);
  }, []);

  const clearFile = () => {
    setParsed(null);
    setFileName(null);
    setParseError(null);
  };

  const runItems = useCallback(
    async (targets: BatchItem[], rowsToRun: Set<number>) => {
      cancelRef.current = false;
      setPhase("running");

      const update = (row: number, patch: Partial<BatchItem>) =>
        setItems((prev) => prev.map((it) => (it.row === row ? { ...it, ...patch } : it)));

      const queue = targets.filter((it) => rowsToRun.has(it.row)).map((it) => it.row);
      let cursor = 0;

      const worker = async () => {
        for (;;) {
          if (cancelRef.current) return;
          const row = queue[cursor++];
          if (row === undefined) return;
          const item = targets.find((it) => it.row === row)!;
          update(row, { status: "running", error: undefined });
          const { result, error } = await scoreOne(item);
          if (cancelRef.current && !result) {
            update(row, { status: "skipped", error: "Cancelled" });
            return;
          }
          update(row, result ? { status: "done", result } : { status: "error", error });
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

      if (cancelRef.current) {
        setItems((prev) =>
          prev.map((it) =>
            rowsToRun.has(it.row) && (it.status === "pending" || it.status === "running")
              ? { ...it, status: "skipped", error: "Cancelled" }
              : it
          )
        );
      }
      setPhase("done");
    },
    []
  );

  const startBatch = () => {
    if (!preview || preview.fileError) return;
    const snapshot = preview.items.map((it) => ({ ...it }));
    setItems(snapshot);
    setMapping(preview.mapping);
    const rows = new Set(snapshot.filter((it) => it.status === "pending").map((it) => it.row));
    void runItems(snapshot, rows);
  };

  const retryFailed = () => {
    const reset = items.map((it) =>
      it.status === "error" || (it.status === "skipped" && !it.invalid)
        ? { ...it, status: "pending" as const, error: undefined }
        : it
    );
    setItems(reset);
    const rows = new Set(reset.filter((it) => it.status === "pending").map((it) => it.row));
    if (rows.size === 0) return;
    void runItems(reset, rows);
  };

  const cancelBatch = () => {
    cancelRef.current = true;
  };

  const startOver = () => {
    cancelRef.current = true;
    setPhase("setup");
    setItems([]);
    setMapping(null);
    clearFile();
  };

  const downloadResults = () => {
    if (!mapping) return;
    const { columns, rows } = resultsToCsv(items, mapping);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    downloadText(`creative-scores-${stamp}.csv`, toCsv(columns, rows));
  };

  const counts = useMemo(() => {
    const c = { total: items.length, done: 0, error: 0, skipped: 0, running: 0, pending: 0 };
    for (const it of items) c[it.status]++;
    return c;
  }, [items]);

  // ---------- Run / results view ----------
  if (phase !== "setup") {
    const finished = counts.done + counts.error + counts.skipped;
    const pct = counts.total ? Math.round((finished / counts.total) * 100) : 0;
    const failed = counts.error + items.filter((it) => it.status === "skipped" && !it.invalid).length;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Batch Scoring</h1>
            <p className="text-sm text-gray-500 mt-1">
              {fileName} · {counts.total} rows
            </p>
          </div>
          <div className="flex gap-2">
            {phase === "running" ? (
              <button
                type="button"
                onClick={cancelBatch}
                className="px-4 py-2 border border-gray-300 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50"
              >
                Stop after current
              </button>
            ) : (
              <>
                {failed > 0 && (
                  <button
                    type="button"
                    onClick={retryFailed}
                    className="px-4 py-2 border border-gray-300 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50"
                  >
                    Retry {failed} failed
                  </button>
                )}
                <button
                  type="button"
                  onClick={startOver}
                  className="px-4 py-2 border border-gray-300 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50"
                >
                  Start over
                </button>
              </>
            )}
            <button
              type="button"
              onClick={downloadResults}
              disabled={counts.done === 0}
              className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
                counts.done > 0
                  ? "bg-brand-600 text-white hover:bg-brand-700"
                  : "bg-gray-100 text-gray-400 cursor-not-allowed"
              }`}
            >
              Download CSV
            </button>
          </div>
        </div>

        {/* Progress */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-gray-700">
              {phase === "running" ? "Scoring…" : "Finished"}
            </span>
            <span className="text-gray-500">
              {finished} / {counts.total} · {pct}%
            </span>
          </div>
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-brand-500 rounded-full transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-gray-500">
            <span><span className="font-semibold text-green-600">{counts.done}</span> scored</span>
            <span><span className="font-semibold text-red-500">{counts.error}</span> failed</span>
            <span><span className="font-semibold text-gray-500">{counts.skipped}</span> skipped</span>
            {phase === "running" && (
              <span><span className="font-semibold text-brand-600">{counts.running}</span> in progress</span>
            )}
          </div>
        </div>

        {/* Results table */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="text-left font-semibold px-4 py-3 w-12">#</th>
                  <th className="text-left font-semibold px-4 py-3">Creative</th>
                  <th className="text-left font-semibold px-4 py-3">Advertiser</th>
                  <th className="text-right font-semibold px-4 py-3">Score</th>
                  <th className="text-left font-semibold px-4 py-3">Recommendation</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.map((it) => (
                  <tr key={it.row} className="align-top">
                    <td className="px-4 py-3 text-gray-400">{it.row}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        {it.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={it.imageUrl}
                            alt=""
                            className="w-10 h-10 rounded object-cover bg-gray-100 flex-shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded bg-gray-100 flex-shrink-0" />
                        )}
                        <div className="min-w-0">
                          {Object.entries(it.passthrough).slice(0, 1).map(([k, v]) => (
                            <p key={k} className="text-gray-900 font-medium truncate">{v || "—"}</p>
                          ))}
                          <p className="text-xs text-gray-400 truncate max-w-[260px]" title={it.imageUrl}>
                            {it.imageUrl || "no URL"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      <p>{it.context.advertiserName || "—"}</p>
                      <p className="text-xs text-gray-400">{it.context.industry}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {it.result ? (
                        <span className={scoreColor(it.result.overall_creative_score)}>
                          {it.result.overall_creative_score}
                        </span>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {it.result ? <RecommendationPill rec={it.result.recommendation} /> : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <StatusCell item={it} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Setup view ----------
  const validCount = preview?.items.filter((it) => !it.invalid).length ?? 0;
  const invalidCount = preview?.items.filter((it) => it.invalid).length ?? 0;
  const warnCount = preview?.items.filter((it) => it.warnings.length > 0).length ?? 0;
  const canStart = !!preview && !preview.fileError && validCount > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Batch Scoring</h1>
        <p className="text-sm text-gray-500 mt-1">
          Upload a CSV of image URLs to score many creatives at once, then download the results.
        </p>
      </div>

      {(parseError || preview?.fileError) && (
        <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
          <span>{parseError || preview?.fileError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-5">
          {/* CSV upload */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-gray-900">Creative List (CSV)</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  One row per creative. Needs an <code className="text-gray-600">image_url</code> column; other columns are optional.
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadText("creative-batch-template.csv", BATCH_TEMPLATE_CSV)}
                className="text-xs font-medium text-brand-600 hover:text-brand-700 whitespace-nowrap"
              >
                Download template
              </button>
            </div>

            {parsed && fileName ? (
              <div className="border-2 border-brand-500 rounded-xl p-4 bg-brand-50/40 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{fileName}</p>
                    <p className="text-xs text-gray-500">
                      {parsed.rows.length} rows · {parsed.headers.length} columns
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearFile}
                    className="text-xs font-medium text-gray-500 hover:text-gray-700"
                  >
                    Remove
                  </button>
                </div>
                {preview && !preview.fileError && (
                  <div className="text-xs text-gray-600 space-y-1">
                    <p>
                      Image URL column: <span className="font-medium">{preview.mapping.imageHeader}</span>
                    </p>
                    <p>
                      Context columns:{" "}
                      {Object.entries(preview.mapping.contextHeaders).length > 0 ? (
                        <span className="font-medium">
                          {Object.entries(preview.mapping.contextHeaders)
                            .map(([k, h]) => `${h} → ${CONTEXT_OUTPUT_HEADERS[k as keyof typeof CONTEXT_OUTPUT_HEADERS]}`)
                            .join(", ")}
                        </span>
                      ) : (
                        <span className="text-gray-400">none, defaults below apply to every row</span>
                      )}
                    </p>
                    {preview.mapping.passthroughHeaders.length > 0 && (
                      <p>
                        Passed through to results:{" "}
                        <span className="font-medium">{preview.mapping.passthroughHeaders.join(", ")}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <label
                className={`flex flex-col items-center justify-center w-full h-40 border-2 border-dashed rounded-xl cursor-pointer transition-colors ${
                  isDragging
                    ? "border-brand-500 bg-brand-50"
                    : "border-gray-300 bg-white hover:border-gray-400 hover:bg-gray-50"
                }`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const f = e.dataTransfer.files[0];
                  if (f) loadFile(f);
                }}
              >
                <p className="text-sm font-medium text-gray-700">
                  Drop a CSV here, or <span className="text-brand-600">browse</span>
                </p>
                <p className="text-xs text-gray-400 mt-1">Up to {MAX_BATCH_ROWS} rows per batch</p>
                <input
                  type="file"
                  className="hidden"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) loadFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
            )}

            {/* Row preview */}
            {preview && !preview.fileError && preview.items.length > 0 && (
              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50 text-gray-500 sticky top-0">
                      <tr>
                        <th className="text-left font-semibold px-3 py-2 w-10">#</th>
                        <th className="text-left font-semibold px-3 py-2">Image URL</th>
                        <th className="text-left font-semibold px-3 py-2">Advertiser</th>
                        <th className="text-left font-semibold px-3 py-2">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {preview.items.map((it) => (
                        <tr key={it.row} className={it.invalid ? "bg-red-50/60" : ""}>
                          <td className="px-3 py-2 text-gray-400">{it.row}</td>
                          <td className="px-3 py-2 text-gray-700 truncate max-w-[220px]" title={it.imageUrl}>
                            {it.imageUrl || <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-3 py-2 text-gray-700">{it.context.advertiserName || <span className="text-gray-300">—</span>}</td>
                          <td className="px-3 py-2">
                            {it.invalid ? (
                              <span className="text-red-600">{it.invalid}</span>
                            ) : it.warnings.length > 0 ? (
                              <span className="text-amber-600" title={it.warnings.join("\n")}>
                                {it.warnings.length} warning{it.warnings.length > 1 ? "s" : ""}
                              </span>
                            ) : (
                              <span className="text-green-600">Ready</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Default context */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
            <div>
              <h2 className="font-semibold text-gray-900">Default Advertiser Context</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Applied to every row. A row&apos;s own column (e.g. <code>advertiser_name</code>) overrides the default.
              </p>
            </div>
            <AdvertiserForm value={context} onChange={onContextChange} />
          </div>
        </div>

        {/* Right column */}
        <div className="lg:col-span-2">
          <div className="sticky top-20 space-y-4">
            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-3">
              <h3 className="font-semibold text-gray-900 text-sm">Batch Summary</h3>
              <dl className="text-sm space-y-2">
                <SummaryRow label="Rows ready to score" value={validCount} tone="green" />
                <SummaryRow label="Rows with warnings" value={warnCount} tone="amber" />
                <SummaryRow label="Rows skipped (bad URL)" value={invalidCount} tone="red" />
              </dl>
              <p className="text-xs text-gray-400 pt-1">
                Runs {CONCURRENCY} at a time. Keep this tab open until it finishes; each row takes a few seconds.
              </p>
            </div>

            <button
              type="button"
              onClick={startBatch}
              disabled={!canStart}
              className={`w-full py-3.5 px-6 rounded-xl font-semibold text-sm transition-all ${
                canStart
                  ? "bg-brand-600 text-white hover:bg-brand-700 shadow-sm hover:shadow-md"
                  : "bg-gray-100 text-gray-400 cursor-not-allowed"
              }`}
            >
              {canStart ? `Score ${validCount} Creative${validCount === 1 ? "" : "s"}` : "Score Batch"}
            </button>
            {!canStart && (
              <p className="text-xs text-gray-400 text-center">
                Upload a CSV with at least one valid image URL to continue
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function scoreColor(score: number) {
  if (score >= 75) return "text-green-600";
  if (score >= 50) return "text-amber-500";
  return "text-red-500";
}

function RecommendationPill({ rec }: { rec: ScoreResult["recommendation"] }) {
  const cls =
    rec === "Include in test"
      ? "bg-green-50 text-green-700 border-green-200"
      : rec === "Modify before testing"
      ? "bg-amber-50 text-amber-700 border-amber-200"
      : "bg-red-50 text-red-700 border-red-200";
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${cls}`}>
      {rec}
    </span>
  );
}

function StatusCell({ item }: { item: BatchItem }) {
  switch (item.status) {
    case "done":
      return <span className="text-xs font-medium text-green-600">Scored</span>;
    case "running":
      return (
        <span className="text-xs font-medium text-brand-600 flex items-center gap-1.5">
          <span className="w-3 h-3 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
          Scoring…
        </span>
      );
    case "error":
      return (
        <span className="text-xs text-red-600" title={item.error}>
          Failed: {item.error}
        </span>
      );
    case "skipped":
      return (
        <span className="text-xs text-gray-500" title={item.invalid ?? item.error}>
          Skipped{item.invalid ? `: ${item.invalid}` : item.error ? `: ${item.error}` : ""}
        </span>
      );
    default:
      return <span className="text-xs text-gray-400">Queued</span>;
  }
}

function SummaryRow({ label, value, tone }: { label: string; value: number; tone: "green" | "amber" | "red" }) {
  const color =
    value === 0 ? "text-gray-300" : tone === "green" ? "text-green-600" : tone === "amber" ? "text-amber-600" : "text-red-600";
  return (
    <div className="flex items-center justify-between">
      <dt className="text-gray-600">{label}</dt>
      <dd className={`font-semibold ${color}`}>{value}</dd>
    </div>
  );
}
