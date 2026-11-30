import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { ScoreRequest, AdvertiserContext } from "@/lib/types";
import { getLlm, extractJsonObject, LlmConfigError } from "@/lib/llm";

// Increase body size limit to 20MB to handle large base64 images
export const config = {
  api: { bodyParser: { sizeLimit: "20mb" } },
};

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
  // Resolved inside the try so a missing key becomes a clear JSON error.
  let llm: ReturnType<typeof getLlm> | undefined;
  try {
    llm = getLlm();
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

    const response = await llm.client.messages.create({
      model: llm.model,
      max_tokens: llm.maxTokens,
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

    // No secrets here: provider, model, stop reason and token counts only.
    console.log(
      `[llm] provider=${llm.provider} model=${llm.model} stop_reason=${response.stop_reason} ` +
        `input_tokens=${response.usage?.input_tokens ?? "?"} output_tokens=${response.usage?.output_tokens ?? "?"}`
    );

    const textBlock = response.content.find((b) => b.type === "text");
    const rawText = textBlock && textBlock.type === "text" ? textBlock.text.trim() : "";

    // Reasoning models (e.g. GLM on Together) spend tokens thinking before they
    // answer. If the cap is hit before any text comes out, say so plainly.
    if (response.stop_reason === "max_tokens" && rawText.length === 0) {
      console.error(`[llm] ${llm.provider}/${llm.model} hit max_tokens (${llm.maxTokens}) with no text output`);
      return NextResponse.json(
        {
          error:
            `The model (${llm.model}) ran out of output tokens before producing a result. ` +
            "Try again, or increase the token limit for this provider.",
        },
        { status: 502 }
      );
    }

    if (rawText.length === 0) {
      return NextResponse.json(
        { error: `No response from the model (${llm.model}). Please try again.` },
        { status: 500 }
      );
    }

    const scoreResult = extractJsonObject(rawText);
    if (
      !scoreResult ||
      typeof scoreResult !== "object" ||
      !("overall_creative_score" in scoreResult) ||
      !("dimensions" in scoreResult)
    ) {
      console.error(`[llm] Failed to parse ${llm.provider}/${llm.model} response:`, rawText);
      return NextResponse.json(
        { error: "Failed to parse scoring response. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json(scoreResult);
  } catch (err) {
    const providerLabel = llm?.provider === "together" ? "Together AI" : "Anthropic";
    const keyEnvVar = llm?.apiKeyEnvVar ?? "ANTHROPIC_API_KEY";

    if (err instanceof LlmConfigError) {
      console.error("[llm] configuration error:", err.message);
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    if (err instanceof Anthropic.AuthenticationError) {
      return NextResponse.json(
        { error: `Invalid API key for ${providerLabel}. Check ${keyEnvVar} in your environment.` },
        { status: 401 }
      );
    }
    if (err instanceof Anthropic.BadRequestError) {
      console.error(`${providerLabel} BadRequestError:`, err.message);
      // Extract the human-readable message from the provider's error body
      const apiMessage = (err as { error?: { error?: { message?: string } } }).error?.error?.message ?? err.message;
      // Surface billing errors clearly
      if (apiMessage.toLowerCase().includes("credit balance")) {
        return NextResponse.json(
          { error: `Your ${providerLabel} API credit balance is too low. Please add credits in the provider console.` },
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
