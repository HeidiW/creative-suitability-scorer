Welcome to the Creative Suitability Scorer for TikTok Ads

## What it does
This is an internal tool for assessing whether an advertiser's existing creative assets 
are suitable for TikTok advertising. It uses Claude's vision API to analyze uploaded 
images or videos and score them across two dimensions:

1. TikTok Creative Fit — how well the creative matches TikTok native best practices
2. Signal & Catalog Readiness — a form-based score assessing the advertiser's 
   data infrastructure suitability

## Tech stack
- Next.js (App Router)
- Tailwind CSS for styling
- Anthropic SDK (@anthropic-ai/sdk) for Claude vision API calls
- Stateless, session-based only - no database in v1.0

## Core features

### 1. Creative Upload
- Drag-and-drop or file picker for image upload (jpg, png, webp)
- Also accepts a URL input as an alternative to uploading
- Converts uploaded image to base64 to pass to Claude vision API

### 2. Advertiser Context Form
Collect the following before scoring:
- Advertiser name
- Industry / product category
- Primary campaign objective (Awareness / Consideration / Conversion)
- Creative style (UGC, Studio-produced, Influencer, Static graphic, Mixed)
- Does the advertiser have a TikTok Pixel installed? (Yes / No / Unsure)
- Do they have a product catalog feed? (Yes / No / In progress)
- Approximate number of active SKUs (dropdown: <10, 10–100, 100–1000, 1000+)
- Are they currently running Smart+ campaigns? (Yes / No)

### 3. Claude Vision Analysis
The uploaded image + advertiser context are sent to Claude (claude-sonnet-5-5) 
via the Anthropic API.

#### Provider switch (optional)
`lib/llm.ts` picks the backend from the `LLM_PROVIDER` environment variable:

- unset / anything else → Anthropic, model `claude-sonnet-5-5` (default)
- `together` → Together AI via its Anthropic-compatible Messages API,
  model `zai-org/GLM-5.3-Flash`, using `TOGETHER_API_KEY`

Each request logs a `[llm] provider=... model=...` line (no secrets) so the
active backend is visible in Vercel logs. API keys come from the environment
only; see `.env.local.example`.

The signal_catalog_score will be calculated from the form inputs 
(pixel installed, catalog ready, SKU count, Smart+ usage).

### 3b. Batch Scoring (CSV)
Switch to **Batch CSV** in the header to score many creatives in one go.

- Upload a CSV with one row per creative. An `image_url` column is required
  (publicly reachable http/https URL). Download the template from the page.
- Optional per-row columns override the on-screen defaults:
  `advertiser_name`, `industry`, `campaign_objective`, `creative_style`,
  `has_tiktok_pixel`, `has_product_catalog`, `active_skus`, `running_smart_plus`.
  Blank or unrecognised values fall back to the defaults and are flagged.
- Any other columns (e.g. `creative_id`) are passed through to the results.
- Rows are scored three at a time through the same `/api/score` route, with
  automatic retry on rate limits. Limit: 200 rows per batch. Keep the tab open.
- **Download CSV** gives one row per creative with every dimension score and
  reasoning, the recommendation, strengths/improvements, and any error.

### 4. Results Display
A clean results page with:
- Overall creative score as a large visual (circular progress or score badge)
- Dimension breakdown as a horizontal bar chart or score grid
- Signal & catalog score separately
- Recommendation as a prominent badge (green / yellow / red)
- Top strengths and improvements as bullet lists
- A "Score another creative" button to reset

Scoring criteria:

- vertical_format_fit: Is the creative designed for 9:16? Does the composition 
  work in a vertical frame, or does it feel cropped/letterboxed from a horizontal 
  original? Check for dead space, awkward framing, or text cut off at edges.

- hook_strength: Does the first frame immediately grab attention? Is there visual 
  motion, a face, surprising imagery, or a bold statement? Weak hooks are static 
  product shots or logo-first openers.

- native_feel: Does this look like organic TikTok content or like an ad? 
  UGC-style, lo-fi, creator-framed content scores high. Glossy studio production 
  with branded lower-thirds scores low.

- sound_on_viability: Is there evidence this creative works with audio? 
  Look for captions/subtitles (suggests sound-on awareness), talking heads, 
  or on-screen text that suggests the creative was designed for a silent viewer. 
  High score = designed for sound-on. Low score = clearly a silent static ad.

- text_overlay_quality: Is text used sparingly and strategically, or is it 
  cluttered? TikTok-native text is bold, minimal, and mobile-readable. Penalize 
  fine print, excessive copy, or text placed near edges.

- human_presence: Does the creative feature a real human being — especially 
  a face, hands, or creator-style presence? Human faces dramatically increase 
  TikTok engagement. A product-only shot with no human element scores low.

- cta_clarity: Is there a clear call to action? It doesn't need to be explicit 
  text — a swipe-up gesture, a URL, or a creator pointing down all count. 
  Absence of any directional cue scores low.

  ## Signal & Catalog Score
  Placeholder

## Recommendation Logic

Recommendation field ranges:
- overall_creative_score >= 65 → "Include in test"
- overall_creative_score 40–64 → "Modify before testing"
- overall_creative_score < 40 → "Exclude"
