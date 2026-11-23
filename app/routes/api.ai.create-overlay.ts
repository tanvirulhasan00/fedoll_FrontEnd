import type { ActionFunctionArgs } from "react-router";
import { analyzeProductWithGemini } from "~/services/aiOverlayService";
import { normalizeGoogleDriveImageUrl } from "~/firebase";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json(
      { error: "Method not allowed. Use POST." },
      { status: 405 }
    );
  }

  try {
    const body = await request.json();
    const imageUrl = body?.imageUrl;
    const productName = body?.productName;
    const apiKey = body?.apiKey;

    if (!imageUrl || typeof imageUrl !== "string") {
      return Response.json(
        { error: "Please provide a valid product image URL or base64 data." },
        { status: 400 }
      );
    }

    let imageBase64 = "";
    let mimeType = "image/jpeg";

    if (imageUrl.startsWith("data:")) {
      // Direct Data URL
      const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mimeType = match[1];
        imageBase64 = match[2];
      } else {
        return Response.json(
          { error: "Invalid image data format." },
          { status: 400 }
        );
      }
    } else {
      // Server-side fetch to bypass browser CORS restrictions
      const fetchTargetUrl = normalizeGoogleDriveImageUrl(imageUrl) || imageUrl;
      const response = await fetch(fetchTargetUrl);
      if (!response.ok) {
        return Response.json(
          { error: `Could not fetch image from provided URL (${response.statusText}).` },
          { status: 400 }
        );
      }
      const contentType = response.headers.get("content-type") || "image/jpeg";
      mimeType = contentType.split(";")[0].trim();
      const arrayBuffer = await response.arrayBuffer();
      imageBase64 = Buffer.from(arrayBuffer).toString("base64");
    }

    // Call Gemini to analyze the product and determine optimal 2D trial room placement
    const analysis = await analyzeProductWithGemini(
      imageBase64,
      mimeType,
      productName,
      apiKey
    );

    return Response.json({
      success: true,
      dataUrl: `data:${mimeType};base64,${imageBase64}`,
      mimeType,
      analysis,
    });
  } catch (error: unknown) {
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
