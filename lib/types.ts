export interface AdvertiserContext {
  advertiserName: string;
  industry: string;
  campaignObjective: "Awareness" | "Consideration" | "Conversion";
  creativeStyle:
    | "UGC"
    | "Studio-produced"
    | "Influencer"
    | "Static graphic"
    | "Mixed";
  hasTikTokPixel: "Yes" | "No" | "Unsure";
  hasProductCatalog: "Yes" | "No" | "In progress";
  activeSKUs: "<10" | "10–100" | "100–1000" | "1000+";
  runningSmartPlus: "Yes" | "No";
}

export interface DimensionScore {
  score: number;
  reasoning: string;
}

export interface ScoreResult {
  overall_creative_score: number;
  dimensions: {
    vertical_format_fit: DimensionScore;
    hook_strength: DimensionScore;
    native_feel: DimensionScore;
    sound_on_viability: DimensionScore;
    text_overlay_quality: DimensionScore;
    human_presence: DimensionScore;
    cta_clarity: DimensionScore;
  };
  signal_catalog_score: number;
  signal_reasoning: string;
  recommendation: "Include in test" | "Modify before testing" | "Exclude";
  top_strengths: [string, string];
  top_improvements: [string, string];
}

export interface ScoreRequest {
  advertiserContext: AdvertiserContext;
  imageBase64?: string;
  imageMediaType?: string;
  imageUrl?: string;
}
