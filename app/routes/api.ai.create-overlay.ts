import type { ActionFunctionArgs } from "react-router";
import {
  fetchImageAsBase64,
  analyzeProductWithGeminiServer,
  generateGhostMannequinOverlayServer,
} from "~/services/geminiTryOn.server";
import {
  verifyRequestAuth,
  enforceRateLimit,
  isAdminSdkConfigured,
} from "~/services/firebaseAdmin.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json(
      { error: "Method not allowed. Use POST." },
      { status: 405 }
    );
  }

  try {
    enforceRateLimit(request, "ai-create-overlay", 20, 60_000);

    const body = await request.json();
    const imageUrl = body?.imageUrl;
    const productName = body?.productName;
    const mode: "ai-ghost-mannequin" | "analyze-only" =
      body?.mode === "analyze-only" ? "analyze-only" : "ai-ghost-mannequin";
    const categoryOverride = body?.categoryOverride;

    // Require verified staff token for admin ghost-mannequin generation when Admin SDK is active
    if (mode === "ai-ghost-mannequin" && isAdminSdkConfigured()) {
      await verifyRequestAuth(request, { requireStaff: true });
    }

    if (!imageUrl || typeof imageUrl !== "string") {
      return Response.json(
        { error: "Please provide a valid product image URL or base64 data." },
        { status: 400 }
      );
    }

    // 1. Server-side image fetch & magic-byte MIME detection (bypasses CORS)
    const sourceImage = await fetchImageAsBase64(imageUrl);

    // 2. Analyze product with Gemini Vision (category, compatible models, chroma-key choice)
    const analysis = await analyzeProductWithGeminiServer(
      sourceImage.base64,
      sourceImage.mimeType,
      productName
    );

    if (
      categoryOverride &&
      ["clothing", "bottoms", "shoes", "cap", "glasses"].includes(categoryOverride)
    ) {
      analysis.category = categoryOverride;
    }

    // Fast analyze-only mode (for already transparent PNGs or quick studio packshots)
    if (mode === "analyze-only") {
      return Response.json({
        success: true,
        mode: "analyze-only",
        dataUrl: sourceImage.dataUrl,
        sourceDataUrl: sourceImage.dataUrl,
        mimeType: sourceImage.mimeType,
        analysis,
      });
    }

    // 3. Generate normalized front-facing ghost-mannequin garment on clean chroma-key backdrop
    try {
      const generated = await generateGhostMannequinOverlayServer(
        sourceImage.base64,
        sourceImage.mimeType,
        analysis,
        productName
      );

      return Response.json({
        success: true,
        mode: "ai-ghost-mannequin",
        generatedDataUrl: generated.generatedDataUrl,
        chromaKey: generated.chromaKey,
        modelUsed: generated.modelUsed,
        dataUrl: sourceImage.dataUrl,
        sourceDataUrl: sourceImage.dataUrl,
        mimeType: sourceImage.mimeType,
        analysis,
      });
    } catch (genErr: unknown) {
      const err = genErr as Error;
      const rawMsg = err?.message || String(err);
      const billingRequired = rawMsg.includes("GEMINI_IMAGE_BILLING_REQUIRED");
      console.warn(
        "Ghost-mannequin AI image generation skipped, falling back to Neural AI Cutout:",
        rawMsg
      );
      return Response.json({
        success: true,
        mode: "neural-fallback",
        billingRequired,
        warning: billingRequired
          ? "Gemini Image Generation needs billing enabled on your API key — automatically running free in-browser Neural AI Cutout instead!"
          : "AI ghost-mannequin renderer was unavailable — running free in-browser Neural AI Cutout instead.",
        dataUrl: sourceImage.dataUrl,
        sourceDataUrl: sourceImage.dataUrl,
        mimeType: sourceImage.mimeType,
        analysis,
      });
    }
  } catch (error: unknown) {
    if (error instanceof Response) return error;
    const err = error as Error;
    console.error("Error in AI overlay generation route:", err);
    return Response.json(
      {
        error:
          err?.message ||
          "Failed to process product image with AI. Ensure GEMINI_API_KEY is configured.",
      },
      { status: 500 }
    );
  }
}
