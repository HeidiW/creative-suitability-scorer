import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { ScoreRequest, AdvertiserContext } from "@/lib/types";

// Increase body size limit to 20MB to handle large base64 images
export const config = {
  api: { bodyParser: { sizeLimit: "20mb" } },
};

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

function buildSignalScore(ctx: AdvertiserContext): number {
  let score = 0;

  // Pixel (0-30 pts)
  if (ctx.hasTikTokPixel === "Yes") score += 30;
  else if (ctx.hasTikTokPixel === "Unsure") score += 10;

  // Catalog (0-25 pts)
  if (ctx.hasProductCatalog === "Yes") score += 25;
  else if (ctx.hasProductCatalog === "In progress") score += 12;

  // SKU count (0-25 pts) — more SKUs = more catalog opportunity
  if (ctx.activeSKUs === "1000+") score += 25;
  else if (ctx.activeSKUs === "100–1000") score += 20;
  else if (ctx.activeSKUs === "10–100") score += 12;
  else score += 5; // <10

  // Smart+ (0-20 pts)
  if (ctx.runningSmartPlus === "Yes") score += 20;

  return Math.min(100, score);
}

function buildSystemPrompt(): string {
  return `You are an expert TikTok advertising strategist and creative performance analyst.
You assess creative assets for their suitability and potential performance on TikTok.

When analyzing a creative, you will receive:
1. The creative image to analyze
2. Advertiser context (brand, industry, campaign objective, creative style)
3. Signal & catalog data (pre-calculated by the system)

Your job is to score the creative across 7 TikTok-specific dimensions and return a precise JSON object.

SCORING GUIDELINES:
- vertical_format_fit: Is the creative designed for 9:16 vertical? Does it fill the frame? Horizontal/square creatives score lower.
- hook_strength: Does the first frame instantly grab attention? Is there a compelling visual hook? Static product shots with no visual tension score lower.
- native_feel: Does it look like organic TikTok content, or does it feel like a TV ad repurposed? Authentic, lo-fi, human content scores higher.
- sound_on_viability: Does the visual content work well with sound? Text on screen, music cues, or dialogue potential boost this score.
- text_overlay_quality: Is text present? Is it readable, well-placed, and purposeful? No text at all scores around 40–50. Poor text placement scores lower.
- human_presence: Are there people in the creative? Real faces and authentic human moments perform better on TikTok.
- cta_clarity: Is there a clear call to action (visual or textual)? Product demos, swipe-up moments, or clear next steps score higher.

IMPORTANT:
- Be honest and calibrated. Don't inflate scores. A studio product shot with no humans deserves low scores on native_feel and human_presence.
- Reasoning should be 1–2 sentences, actionable, and specific to what you observe.
- The signal_catalog_score and signal_reasoning are provided to you by the system — do NOT recalculate them, just pass them through verbatim.
- Return ONLY valid JSON matching the exact schema below. No markdown, no explanation outside the JSON.

REQUIRED RESPONSE FORMAT:
{
  "overall_creative_score": <number 0-100, weighted average of dimension scores>,
  "dimensions": {
    "vertical_format_fit": { "score": <0-100>, "reasoning": "<string>" },
    "hook_strength": { "score": <0-100>, "reasoning": "<string>" },
    "native_feel": { "score": <0-100>, "reasoning": "<string>" },
    "sound_on_viability": { "score": <0-100>, "reasoning": "<string>" },
    "text_overlay_quality": { "score": <0-100>, "reasoning": "<string>" },
    "human_presence": { "score": <0-100>, "reasoning": "<string>" },
    "cta_clarity": { "score": <0-100>, "reasoning": "<string>" }
  },
  "signal_catalog_score": <number provided by system>,
  "signal_reasoning": "<string provided by system>",
  "recommendation": "<one of: Include in test | Modify before testing | Exclude>",
  "top_strengths": ["<string>", "<string>"],
  "top_improvements": ["<string>", "<string>"]
}

Recommendation logic:
- "Include in test": overall_creative_score >= 70
- "Modify before testing": overall_creative_score >= 45 and < 70
- "Exclude": overall_creative_score < 45`;
}

function buildUserPrompt(ctx: AdvertiserContext, signalScore: number, signalReasoning: string): string {
  return `Please analyze this creative asset for TikTok advertising suitability.

ADVERTISER CONTEXT:
- Brand: ${ctx.advertiserName || "Not specified"}
- Industry: ${ctx.industry || "Not specified"}
- Campaign Objective: ${ctx.campaignObjective}
- Creative Style (declared): ${ctx.creativeStyle}

SIGNAL & CATALOG DATA (pre-calculated — pass through verbatim):
- signal_catalog_score: ${signalScore}
- signal_reasoning: "${signalReasoning}"

Please evaluate the creative image and return the JSON score object as specified.`;
}

function buildSignalReasoning(ctx: AdvertiserContext, score: number): string {
  const parts: string[] = [];

  if (ctx.hasTikTokPixel === "Yes") parts.push("TikTok Pixel is active");
  else if (ctx.hasTikTokPixel === "Unsure") parts.push("Pixel status is unclear");
  else parts.push("No TikTok Pixel detected");

  if (ctx.hasProductCatalog === "Yes") parts.push("product catalog is ready");
  else if (ctx.hasProductCatalog === "In progress") parts.push("catalog is in progress");
  else parts.push("no product catalog available");

  const skuNote = ctx.activeSKUs === "<10"
    ? "very small product range"
    : ctx.activeSKUs === "1000+"
    ? "large catalog depth"
    : `${ctx.activeSKUs} active SKUs`;
  parts.push(skuNote);

  if (ctx.runningSmartPlus === "Yes") parts.push("Smart+ already in use");

  const level = score >= 75 ? "strong" : score >= 50 ? "moderate" : "limited";
  return `Signal readiness is ${level}: ${parts.join(", ")}.`;
}

export async function POST(req: NextRequest) {
  try {
    const body: ScoreRequest = await req.json();
    const { advertiserContext, imageBase64, imageMediaType, imageUrl } = body;

    if (!imageBase64 && !imageUrl) {
      return NextResponse.json(
        { error: "No image provided. Please upload an image or provide a URL." },
        { status: 400 }
      );
    }

    const signalScore = buildSignalScore(advertiserContext);
    const signalReasoning = buildSignalReasoning(advertiserContext, signalScore);

    // Build image content block
    type SupportedMediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";
    const SUPPORTED_MEDIA_TYPES: SupportedMediaType[] = [
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
    ];

    const resolvedMediaType: SupportedMediaType = SUPPORTED_MEDIA_TYPES.includes(
      imageMediaType as SupportedMediaType
    )
      ? (imageMediaType as SupportedMediaType)
      : "image/jpeg";

    type ImageSource =
      | { type: "base64"; media_type: SupportedMediaType; data: string }
      | { type: "url"; url: string };

    const imageSource: ImageSource = imageBase64
      ? {
          type: "base64",
          media_type: resolvedMediaType,
          data: imageBase64,
        }
      : {
          type: "url",
          url: imageUrl!,
        };

    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: buildSystemPrompt(),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: imageSource,
            },
            {
              type: "text",
              text: buildUserPrompt(advertiserContext, signalScore, signalReasoning),
            },
          ],
        },
      ],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return NextResponse.json(
        { error: "No response from Claude. Please try again." },
        { status: 500 }
      );
    }

    // Strip markdown code fences if present
    const rawText = textBlock.text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "");

    let scoreResult;
    try {
      scoreResult = JSON.parse(rawText);
    } catch {
      console.error("Failed to parse Claude response:", rawText);
      return NextResponse.json(
        { error: "Failed to parse scoring response. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json(scoreResult);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return NextResponse.json(
        { error: "Invalid API key. Check your ANTHROPIC_API_KEY in .env.local." },
        { status: 401 }
      );
    }
    if (err instanceof Anthropic.BadRequestError) {
      console.error("Anthropic BadRequestError:", err.message);
      // Extract the human-readable message from Anthropic's error body
      const apiMessage = (err as { error?: { error?: { message?: string } } }).error?.error?.message ?? err.message;
      // Surface billing errors clearly
      if (apiMessage.toLowerCase().includes("credit balance")) {
        return NextResponse.json(
          { error: "Your Anthropic API credit balance is too low. Please add credits at console.anthropic.com → Plans & Billing." },
          { status: 402 }
        );
      }
      return NextResponse.json(
        { error: `Image processing failed: ${apiMessage}` },
        { status: 400 }
      );
    }
    if (err instanceof Anthropic.RateLimitError) {
      return NextResponse.json(
        { error: "Rate limit reached. Please wait a moment and try again." },
        { status: 429 }
      );
    }
    console.error("API route error:", err);
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }
}
