"use client";

import { ScoreResult } from "@/lib/types";

interface ScoreResultsProps {
  result: ScoreResult;
  advertiserName: string;
  onReset: () => void;
}

const DIMENSION_LABELS: Record<string, string> = {
  vertical_format_fit: "Vertical Format Fit",
  hook_strength: "Hook Strength",
  native_feel: "Native Feel",
  sound_on_viability: "Sound-On Viability",
  text_overlay_quality: "Text Overlay Quality",
  human_presence: "Human Presence",
  cta_clarity: "CTA Clarity",
};

function scoreColor(score: number) {
  if (score >= 75) return "text-green-600";
  if (score >= 50) return "text-amber-500";
  return "text-red-500";
}

function barColor(score: number) {
  if (score >= 75) return "bg-green-500";
  if (score >= 50) return "bg-amber-400";
  return "bg-red-400";
}

function recommendationConfig(rec: ScoreResult["recommendation"]) {
  switch (rec) {
    case "Include in test":
      return {
        bg: "bg-green-50",
        border: "border-green-200",
        text: "text-green-700",
        dot: "bg-green-500",
        icon: "✓",
      };
    case "Modify before testing":
      return {
        bg: "bg-amber-50",
        border: "border-amber-200",
        text: "text-amber-700",
        dot: "bg-amber-500",
        icon: "⚠",
      };
    case "Exclude":
      return {
        bg: "bg-red-50",
        border: "border-red-200",
        text: "text-red-700",
        dot: "bg-red-500",
        icon: "✕",
      };
  }
}

function CircleScore({ score }: { score: number }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const progress = (score / 100) * circumference;

  const strokeColor =
    score >= 75 ? "#22c55e" : score >= 50 ? "#f59e0b" : "#ef4444";

  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width="140" height="140" className="-rotate-90">
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth="10"
        />
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="10"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - progress}
          strokeLinecap="round"
          style={{ transition: "stroke-dashoffset 0.6s ease" }}
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className={`text-3xl font-bold ${scoreColor(score)}`}>{score}</span>
        <span className="text-xs text-gray-400 font-medium">/ 100</span>
      </div>
    </div>
  );
}

export default function ScoreResults({
  result,
  advertiserName,
  onReset,
}: ScoreResultsProps) {
  const rec = recommendationConfig(result.recommendation);
  const dimensions = Object.entries(result.dimensions) as [
    keyof typeof DIMENSION_LABELS,
    { score: number; reasoning: string }
  ][];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Scoring Results</h2>
          {advertiserName && (
            <p className="text-sm text-gray-500 mt-0.5">{advertiserName}</p>
          )}
        </div>
        <button
          onClick={onReset}
          className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Score Another
        </button>
      </div>

      {/* Top scores row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Overall Creative Score */}
        <div className="sm:col-span-1 bg-white rounded-2xl border border-gray-200 p-5 flex flex-col items-center gap-2 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
            Creative Score
          </p>
          <CircleScore score={result.overall_creative_score} />
          <p className="text-sm text-gray-500 text-center">TikTok Creative Fit</p>
        </div>

        {/* Signal & Catalog Score */}
        <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-4 shadow-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1">
              Signal & Catalog Score
            </p>
            <div className="flex items-end gap-2">
              <span className={`text-4xl font-bold ${scoreColor(result.signal_catalog_score)}`}>
                {result.signal_catalog_score}
              </span>
              <span className="text-gray-400 text-sm mb-1">/ 100</span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full mt-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${barColor(result.signal_catalog_score)}`}
                style={{ width: `${result.signal_catalog_score}%` }}
              />
            </div>
          </div>
          <p className="text-sm text-gray-600 leading-relaxed">{result.signal_reasoning}</p>
        </div>

        {/* Recommendation */}
        <div className={`rounded-2xl border p-5 flex flex-col justify-between shadow-sm ${rec.bg} ${rec.border}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-3">
            Recommendation
          </p>
          <div className="flex flex-col gap-3">
            <div className={`flex items-center gap-2 ${rec.text}`}>
              <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${rec.dot}`} />
              <span className="text-base font-semibold">{result.recommendation}</span>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Top Strengths
              </p>
              <ul className="space-y-1">
                {result.top_strengths.map((s, i) => (
                  <li key={i} className="text-sm text-gray-700 flex gap-1.5">
                    <span className="text-green-500 mt-0.5 flex-shrink-0">+</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Top Improvements
              </p>
              <ul className="space-y-1">
                {result.top_improvements.map((s, i) => (
                  <li key={i} className="text-sm text-gray-700 flex gap-1.5">
                    <span className="text-amber-500 mt-0.5 flex-shrink-0">→</span>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Dimension Breakdown */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100">
          <h3 className="font-semibold text-gray-900">Dimension Breakdown</h3>
        </div>
        <div className="divide-y divide-gray-50">
          {dimensions.map(([key, dim]) => (
            <div key={key} className="px-5 py-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-700">
                  {DIMENSION_LABELS[key] ?? key}
                </span>
                <span className={`text-sm font-bold ${scoreColor(dim.score)}`}>
                  {dim.score}
                </span>
              </div>
              <div className="h-2 bg-gray-100 rounded-full overflow-hidden mb-2">
                <div
                  className={`h-full rounded-full transition-all ${barColor(dim.score)}`}
                  style={{ width: `${dim.score}%` }}
                />
              </div>
              <p className="text-xs text-gray-500 leading-relaxed">{dim.reasoning}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Reset CTA */}
      <div className="text-center pt-2">
        <button
          onClick={onReset}
          className="px-8 py-3 bg-brand-600 text-white font-medium rounded-xl hover:bg-brand-700 transition-colors shadow-sm"
        >
          Score Another Creative
        </button>
      </div>
    </div>
  );
}
