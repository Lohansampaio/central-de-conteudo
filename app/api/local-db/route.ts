import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { INITIAL_DATA } from "@/lib/initialData";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "central-db.json");

function isLocalhostRequest(req: NextRequest): boolean {
  const host = (req.headers.get("host") || "").toLowerCase();
  return (
    host.startsWith("localhost:") ||
    host === "localhost" ||
    host.startsWith("127.0.0.1:") ||
    host === "127.0.0.1"
  );
}

export async function GET(req: NextRequest) {
  if (!isLocalhostRequest(req)) {
    return NextResponse.json(
      { error: "Banco em disco disponível apenas localmente no seu PC." },
      { status: 403 }
    );
  }

  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(DB_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      return NextResponse.json({
        exists: true,
        path: DB_FILE,
        data: parsed,
      });
    } catch {
      // Se o arquivo ainda não existir, cria com os dados iniciais
      await fs.writeFile(
        DB_FILE,
        JSON.stringify(INITIAL_DATA, null, 2),
        "utf-8"
      );
      return NextResponse.json({
        exists: false,
        path: DB_FILE,
        data: INITIAL_DATA,
      });
    }
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao ler banco local no disco.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isLocalhostRequest(req)) {
    return NextResponse.json(
      { error: "Banco em disco disponível apenas localmente no seu PC." },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    if (!body || !Array.isArray(body.frentes)) {
      return NextResponse.json(
        { error: "Formato de dados inválido." },
        { status: 400 }
      );
    }

    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      DB_FILE,
      JSON.stringify(
        {
          frentes: body.frentes,
          pecas: body.pecas || [],
          ideias: body.ideias || [],
          temas: body.temas || {},
          atualizadoEm: new Date().toISOString(),
        },
        null,
        2
      ),
      "utf-8"
    );

    return NextResponse.json({ ok: true, path: DB_FILE });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao salvar no disco local.",
      },
      { status: 500 }
    );
  }
}
