"use client";

import { useState } from "react";
import UploadZone from "@/components/UploadZone";
import AdvertiserForm from "@/components/AdvertiserForm";
import ScoreResults from "@/components/ScoreResults";
import BatchScorer from "@/components/BatchScorer";
import { AdvertiserContext, ScoreResult } from "@/lib/types";

const DEFAULT_CONTEXT: AdvertiserContext = {
  advertiserName: "",
  industry: "",
  campaignObjective: "Conversion",
  creativeStyle: "UGC",
  hasTikTokPixel: "No",
  hasProductCatalog: "No",
  activeSKUs: "10–100",
  runningSmartPlus: "No",
};

type ImageData = {
  base64?: string;
  mediaType?: string;
  url?: string;
  preview?: string;
};

type AppState = "form" | "loading" | "results";
type Mode = "single" | "batch";

export default function Home() {
  const [mode, setMode] = useState<Mode>("single");
  const [appState, setAppState] = useState<AppState>("form");
  const [imageData, setImageData] = useState<ImageData>({});
  const [context, setContext] = useState<AdvertiserContext>(DEFAULT_CONTEXT);
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canSubmit =
    (imageData.base64 || imageData.url) &&
    context.advertiserName.trim() &&
    context.industry.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setError(null);
    setAppState("loading");

    try {
      const res = await fetch("/api/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          advertiserContext: context,
          imageBase64: imageData.base64,
          imageMediaType: imageData.mediaType,
          imageUrl: imageData.url,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Scoring failed. Please try again.");
        setAppState("form");
        return;
      }

      setResult(data);
      setAppState("results");
    } catch {
      setError("Network error. Please check your connection and try again.");
      setAppState("form");
    }
  };

  const handleReset = () => {
    setAppState("form");
    setImageData({});
    setContext(DEFAULT_CONTEXT);
    setResult(null);
    setError(null);
  };

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center gap-3">
          <div className="flex items-center justify-center w-7 h-7 bg-black rounded-lg flex-shrink-0">
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white">
              <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.24 8.24 0 004.84 1.56V6.8a4.86 4.86 0 01-1.07-.11z" />
            </svg>
          </div>
          <div className="h-5 w-px bg-gray-200" />
          <span className="text-sm font-semibold text-gray-900">Creative Suitability Scorer</span>
          <div className="ml-auto flex items-center gap-3">
            {appState !== "loading" && (
              <div className="flex gap-1 p-1 bg-gray-100 rounded-lg">
                {(["single", "batch"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      mode === m ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    {m === "single" ? "Single" : "Batch CSV"}
                  </button>
                ))}
              </div>
            )}
            <span className="text-xs text-gray-400 font-medium hidden sm:block">
              Internal Tool · TikTok Ad Readiness
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        {mode === "batch" ? (
          <BatchScorer context={context} onContextChange={setContext} />
        ) : appState === "results" && result ? (
          <ScoreResults
            result={result}
            advertiserName={context.advertiserName}
            onReset={handleReset}
          />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Page title */}
            <div>
              <h1 className="text-2xl font-bold text-gray-900">
                Assess Creative Suitability
              </h1>
              <p className="text-sm text-gray-500 mt-1">
                Upload a creative asset and fill in advertiser context to get a TikTok suitability score.
              </p>
            </div>

            {/* Error banner */}
            {error && (
              <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
                <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.07 16.5c-.77.833.192 2.5 1.732 2.5z" />
                </svg>
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              {/* Left column: upload + form */}
              <div className="lg:col-span-3 space-y-5">
                {/* Creative Upload */}
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
                  <div>
                    <h2 className="font-semibold text-gray-900">Creative Asset</h2>
                    <p className="text-xs text-gray-400 mt-0.5">Upload an image or provide a URL</p>
                  </div>
                  <UploadZone onImageReady={setImageData} />
                </div>

                {/* Advertiser Context */}
                <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
                  <div>
                    <h2 className="font-semibold text-gray-900">Advertiser Context</h2>
                    <p className="text-xs text-gray-400 mt-0.5">
                      This data informs the Signal & Catalog score
                    </p>
                  </div>
                  <AdvertiserForm value={context} onChange={setContext} />
                </div>
              </div>

              {/* Right column: summary + submit */}
              <div className="lg:col-span-2">
                <div className="sticky top-20 space-y-4">
                  {/* Checklist */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-3">
                    <h3 className="font-semibold text-gray-900 text-sm">Before Scoring</h3>
                    <ul className="space-y-2.5">
                      <ChecklistItem
                        done={!!(imageData.base64 || imageData.url)}
                        label="Creative asset uploaded"
                      />
                      <ChecklistItem
                        done={!!context.advertiserName.trim()}
                        label="Advertiser name filled in"
                      />
                      <ChecklistItem
                        done={!!context.industry.trim()}
                        label="Industry / category filled in"
                      />
                      <ChecklistItem
                        done={context.hasTikTokPixel !== "No"}
                        label="Pixel status confirmed"
                        optional
                      />
                    </ul>
                  </div>

                  {/* What gets scored */}
                  <div className="bg-gray-50 rounded-2xl border border-gray-200 p-5 space-y-3">
                    <h3 className="font-semibold text-gray-700 text-sm">What Gets Scored</h3>
                    <ul className="space-y-1.5 text-xs text-gray-500">
                      {[
                        "Vertical Format Fit",
                        "Hook Strength",
                        "Native Feel",
                        "Sound-On Viability",
                        "Text Overlay Quality",
                        "Human Presence",
                        "CTA Clarity",
                        "Signal & Catalog Readiness",
                      ].map((item) => (
                        <li key={item} className="flex items-center gap-2">
                          <div className="w-1 h-1 rounded-full bg-gray-300 flex-shrink-0" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Submit button */}
                  <button
                    type="submit"
                    disabled={!canSubmit || appState === "loading"}
                    className={`w-full py-3.5 px-6 rounded-xl font-semibold text-sm transition-all ${
                      canSubmit && appState !== "loading"
                        ? "bg-brand-600 text-white hover:bg-brand-700 shadow-sm hover:shadow-md"
                        : "bg-gray-100 text-gray-400 cursor-not-allowed"
                    }`}
                  >
                    {appState === "loading" ? (
                      <span className="flex items-center justify-center gap-2">
                        <LoadingSpinner />
                        Analyzing with Claude…
                      </span>
                    ) : (
                      "Score This Creative"
                    )}
                  </button>

                  {!canSubmit && (
                    <p className="text-xs text-gray-400 text-center">
                      Add a creative, advertiser name, and industry to continue
                    </p>
                  )}
                </div>
              </div>
            </div>
          </form>
        )}
      </main>

      {/* Loading overlay */}
      {appState === "loading" && (
        <div className="fixed inset-0 bg-white/80 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-8 flex flex-col items-center gap-4 max-w-sm mx-4 text-center">
            <div className="relative">
              <div className="w-16 h-16 border-4 border-gray-100 rounded-full" />
              <div className="absolute inset-0 w-16 h-16 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
            </div>
            <div>
              <p className="font-semibold text-gray-900">Analyzing your creative…</p>
              <p className="text-sm text-gray-400 mt-1">
                Claude is reviewing the asset across 7 TikTok dimensions
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChecklistItem({
  done,
  label,
  optional = false,
}: {
  done: boolean;
  label: string;
  optional?: boolean;
}) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <div
        className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${
          done ? "bg-green-500" : optional ? "bg-gray-100" : "bg-gray-200"
        }`}
      >
        {done ? (
          <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <div className={`w-1.5 h-1.5 rounded-full ${optional ? "bg-gray-300" : "bg-gray-400"}`} />
        )}
      </div>
      <span className={done ? "text-gray-700" : optional ? "text-gray-400" : "text-gray-500"}>
        {label}
        {optional && <span className="text-gray-300 ml-1">(optional)</span>}
      </span>
    </li>
  );
}

function LoadingSpinner() {
  return (
    <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}
