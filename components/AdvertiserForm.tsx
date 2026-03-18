"use client";

import { AdvertiserContext } from "@/lib/types";

interface AdvertiserFormProps {
  value: AdvertiserContext;
  onChange: (value: AdvertiserContext) => void;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-medium text-gray-700">{label}</label>
      {children}
    </div>
  );
}

const selectClass =
  "w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent appearance-none";

const inputClass =
  "w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent";

export default function AdvertiserForm({ value, onChange }: AdvertiserFormProps) {
  const update = <K extends keyof AdvertiserContext>(key: K, val: AdvertiserContext[K]) =>
    onChange({ ...value, [key]: val });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {/* Advertiser Name */}
      <Field label="Advertiser Name">
        <input
          type="text"
          value={value.advertiserName}
          onChange={(e) => update("advertiserName", e.target.value)}
          placeholder="e.g. Acme Corp"
          className={inputClass}
        />
      </Field>

      {/* Industry */}
      <Field label="Industry / Product Category">
        <input
          type="text"
          value={value.industry}
          onChange={(e) => update("industry", e.target.value)}
          placeholder="e.g. Fashion, Beauty, CPG"
          className={inputClass}
        />
      </Field>

      {/* Campaign Objective */}
      <Field label="Primary Campaign Objective">
        <div className="relative">
          <select
            value={value.campaignObjective}
            onChange={(e) =>
              update("campaignObjective", e.target.value as AdvertiserContext["campaignObjective"])
            }
            className={selectClass}
          >
            <option>Awareness</option>
            <option>Consideration</option>
            <option>Conversion</option>
          </select>
          <ChevronDown />
        </div>
      </Field>

      {/* Creative Style */}
      <Field label="Creative Style">
        <div className="relative">
          <select
            value={value.creativeStyle}
            onChange={(e) =>
              update("creativeStyle", e.target.value as AdvertiserContext["creativeStyle"])
            }
            className={selectClass}
          >
            <option>UGC</option>
            <option>Studio-produced</option>
            <option>Influencer</option>
            <option>Static graphic</option>
            <option>Mixed</option>
          </select>
          <ChevronDown />
        </div>
      </Field>

      {/* TikTok Pixel */}
      <Field label="TikTok Pixel Installed?">
        <div className="flex gap-2">
          {(["Yes", "No", "Unsure"] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => update("hasTikTokPixel", opt)}
              className={`flex-1 py-2 text-sm font-medium rounded-lg border transition-colors ${
                value.hasTikTokPixel === opt
                  ? "bg-brand-600 border-brand-600 text-white"
                  : "bg-white border-gray-300 text-gray-600 hover:border-gray-400"
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </Field>

      {/* Product Catalog */}
      <Field label="Product Catalog Feed?">
        <div className="flex gap-2">
          {(["Yes", "No", "In progress"] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => update("hasProductCatalog", opt)}
              className={`flex-1 py-2 text-sm font-medium rounded-lg border transition-colors ${
                value.hasProductCatalog === opt
                  ? "bg-brand-600 border-brand-600 text-white"
                  : "bg-white border-gray-300 text-gray-600 hover:border-gray-400"
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </Field>

      {/* Active SKUs */}
      <Field label="Approximate Active SKUs">
        <div className="relative">
          <select
            value={value.activeSKUs}
            onChange={(e) =>
              update("activeSKUs", e.target.value as AdvertiserContext["activeSKUs"])
            }
            className={selectClass}
          >
            <option value="<10">&lt;10</option>
            <option value="10–100">10–100</option>
            <option value="100–1000">100–1,000</option>
            <option value="1000+">1,000+</option>
          </select>
          <ChevronDown />
        </div>
      </Field>

      {/* Smart+ */}
      <Field label="Running Smart+ Campaigns?">
        <div className="flex gap-2">
          {(["Yes", "No"] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => update("runningSmartPlus", opt)}
              className={`flex-1 py-2 text-sm font-medium rounded-lg border transition-colors ${
                value.runningSmartPlus === opt
                  ? "bg-brand-600 border-brand-600 text-white"
                  : "bg-white border-gray-300 text-gray-600 hover:border-gray-400"
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      </Field>
    </div>
  );
}

function ChevronDown() {
  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3">
      <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
    </div>
  );
}
