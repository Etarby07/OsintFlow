import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  const token = process.env.OSINTFLOW_ACCESS_TOKEN;
  const supplied = req.headers.get("x-osintflow-token") ?? req.cookies.get("osintflow_token")?.value;
  return NextResponse.json({
    ok: true,
    service: "osintflow",
    authRequired: Boolean(token),
    authenticated: !token || supplied === token,
  });
}
