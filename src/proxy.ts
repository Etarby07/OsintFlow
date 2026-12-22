import { NextRequest, NextResponse } from "next/server";

const buckets = new Map<string, { count: number; reset: number }>();
const EXPENSIVE = ["/api/osint/dirbuster", "/api/osint/user", "/api/osint/emailgen", "/api/osint/subdomain"];

function rateLimited(key: string, limit: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) {
    buckets.set(key, { count: 1, reset: now + 60_000 });
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/api/health") return NextResponse.next();

  const token = process.env.OSINTFLOW_ACCESS_TOKEN;
  if (token) {
    const supplied = req.headers.get("x-osintflow-token") ?? req.cookies.get("osintflow_token")?.value;
    if (supplied !== token) {
      return NextResponse.json({ error: "Token de acceso requerido" }, { status: 401 });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.get("host")) {
          return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
        }
      } catch {
        return NextResponse.json({ error: "Origen no válido" }, { status: 403 });
      }
    }
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  const expensive = EXPENSIVE.some((path) => pathname.startsWith(path));
  if (rateLimited(`${ip}:${expensive ? "expensive" : "api"}`, expensive ? 30 : 180)) {
    return NextResponse.json(
      { error: "Demasiadas peticiones; espera un minuto" },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
