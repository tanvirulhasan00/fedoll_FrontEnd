import type { ActionFunctionArgs } from "react-router";
import {
  generateVirtualTryOnServer,
  type VirtualTryOnItemInput,
} from "~/services/geminiTryOn.server";
import { enforceRateLimit } from "~/services/firebaseAdmin.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json(
      { error: "Method not allowed. Use POST." },
      { status: 405 }
    );
  }

  try {
    enforceRateLimit(request, "ai-virtual-try-on", 10, 300_000);
    const body = await request.json();
    const avatarType = body?.avatarType || "male";
    const customUserPhotoDataUrl = body?.customUserPhotoDataUrl;
    const studioTheme = body?.studioTheme || "light";
    const fitStyle = body?.fitStyle || "regular";
    const tuckTop = Boolean(body?.tuckTop);
    const items: VirtualTryOnItemInput[] = Array.isArray(body?.items) ? body.items : [];

    if (items.length === 0) {
      return Response.json(
        { error: "Equip at least one garment or accessory to generate an AI Try-On look." },
        { status: 400 }
      );
    }

    if (avatarType === "custom" && (!customUserPhotoDataUrl || typeof customUserPhotoDataUrl !== "string")) {
      return Response.json(
        { error: "Please upload your photo to generate a 'Try On Me' render." },
        { status: 400 }
      );
    }

    const result = await generateVirtualTryOnServer({
      avatarType,
      customUserPhotoDataUrl,
      studioTheme,
      fitStyle,
      tuckTop,
      items,
      apiKey: body?.apiKey,
    });

    return Response.json({
      success: true,
      imageDataUrl: result.imageDataUrl,
      modelUsed: result.modelUsed,
      dressedItemsCount: result.dressedItemsCount,
    });
  } catch (error: unknown) {
    if (error instanceof Response) return error;
    const err = error as Error;
    const rawMsg = err?.message || "";
    const billingRequired = rawMsg.includes("GEMINI_IMAGE_BILLING_REQUIRED");
    console.error("Error in /api/ai/virtual-try-on:", rawMsg || err);
    return Response.json(
      {
        error: billingRequired
          ? "Photorealistic AI Try-On requires enabling billing on your Gemini API key in Google AI Studio (Free Tier image-generation quota is 0). You can use 2D Studio + Free Neural Cutout immediately!"
          : rawMsg ||
            "Failed to generate photorealistic AI Try-On render. Ensure GEMINI_API_KEY is configured.",
        billingRequired,
      },
      { status: billingRequired ? 402 : 500 }
    );
  }
}
