import type { ActionFunctionArgs } from "react-router";
import {
  verifyRequestAuth,
  enforceRateLimit,
} from "~/services/firebaseAdmin.server";
import { evaluateCustomerCourierRisk } from "~/services/courier.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  try {
    enforceRateLimit(request, "courier-risk", 40, 60_000);
    await verifyRequestAuth(request, { requireStaff: true });

    const body = await request.json();
    const phone = String(body?.phone || "").trim();
    if (!phone) {
      return Response.json({ error: "Customer phone number is required." }, { status: 400 });
    }

    const report = await evaluateCustomerCourierRisk(phone);
    return Response.json({ success: true, report });
  } catch (err: unknown) {
    if (err instanceof Response) return err;
    const error = err as Error;
    console.error("[api.courier.fraud-check] Error:", error);
    return Response.json(
      { error: error?.message || "Could not evaluate customer COD risk." },
      { status: 500 }
    );
  }
}
