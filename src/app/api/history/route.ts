import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

const ALLOWED_TOOLS = new Set(["user","email","phone","callerid","pgp","pep","emailgen","ipdomain","anonymity","subdomain","whoishistory","techstack","headers","dirbuster","exif","document","stego","image","webcam","hibp","pastebin","darkweb","link","dorks","decoder","wifi","tracking"]);
const TOOL_LABELS: Record<string, string> = {
  user: "Búsqueda de Usuario",
  email: "Análisis de Email",
  ipdomain: "IP y Dominio",
  phone: "Teléfono",
  exif: "Metadatos EXIF",
};

export async function GET(req: NextRequest) {
  try {
    const tool = req.nextUrl.searchParams.get("tool");
    const items = db.list(tool, 200);
    return NextResponse.json({
      items: items.map((i) => ({
        id: i.id,
        tool: i.tool,
        toolLabel: TOOL_LABELS[i.tool] ?? i.tool,
        query: i.query,
        results: i.results,
        createdAt: i.createdAt,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error interno" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const tool = String(body?.tool ?? "").trim();
    const query = String(body?.query ?? "").trim();
    const results = body?.results;
    if (!ALLOWED_TOOLS.has(tool) || !query || query.length > 500) {
      return NextResponse.json({ error: "tool o query no válidos" }, { status: 400 });
    }
    const resultsStr = JSON.stringify(results ?? null);
    if (resultsStr.length > 50000) {
      return NextResponse.json({ error: "Resultados demasiado grandes para el historial" }, { status: 413 });
    }
    const item = db.create(tool, query, resultsStr);
    return NextResponse.json({ id: item.id, createdAt: item.createdAt });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error interno" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (id) {
      const deleted = db.delete(id);
      if (!deleted) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
      return NextResponse.json({ ok: true, deleted: id });
    }
    // No id => clear all
    db.clear();
    return NextResponse.json({ ok: true, cleared: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error interno" },
      { status: 500 }
    );
  }
}
