import { NextRequest, NextResponse } from "next/server";
import { abrirStore, nuvemConfigurada } from "@/lib/serverStore";
import type { FuncaoFunil, Peca, TipoSticker } from "@/lib/types";

/**
 * Rota das automações (n8n).
 * GET  ?frente=netgool&de=YYYY-MM-DD&ate=YYYY-MM-DD  -> contexto para gerar stories
 * POST { frente, stories: [...] }                      -> grava os stories (substitui, nas mesmas datas,
 *                                                         os do n8n ainda em "Ideia" e sem arquivo)
 * Cabeçalho obrigatório: x-central-key = N8N_KEY (variável de ambiente).
 * Sem N8N_KEY configurada, só aceita chamadas do próprio PC (localhost) e no modo local.
 */

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const FUNCOES: FuncaoFunil[] = ["Atrair", "Qualificar", "Conectar", "Vender", "Comunidade"];
const STICKERS: TipoSticker[] = ["nenhum", "enquete", "caixinha", "quiz", "link", "contagem", "outro"];

function autorizado(req: NextRequest): string | null {
  const chave = process.env.N8N_KEY || "";
  if (chave) return req.headers.get("x-central-key") === chave ? null : "Chave inválida (x-central-key).";
  const host = (req.headers.get("host") || "").toLowerCase();
  const local = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  if (!local || nuvemConfigurada()) return "Configure N8N_KEY para usar esta rota fora do seu PC.";
  return null;
}

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function GET(req: NextRequest) {
  const erro = autorizado(req);
  if (erro) return NextResponse.json({ error: erro }, { status: 401 });

  const q = req.nextUrl.searchParams;
  const frenteId = q.get("frente") || "";
  const de = q.get("de") || "";
  const ate = q.get("ate") || de;
  if (!frenteId || !DATA_RE.test(de) || !DATA_RE.test(ate)) {
    return NextResponse.json({ error: "Use ?frente=...&de=YYYY-MM-DD&ate=YYYY-MM-DD" }, { status: 400 });
  }

  try {
    const store = await abrirStore();
    const frente = await store.frente(frenteId);
    if (!frente) return NextResponse.json({ error: `Frente "${frenteId}" não encontrada.` }, { status: 404 });
    const temas = await store.temas();
    const meses = Array.from(new Set([de.slice(0, 7), ate.slice(0, 7)]));
    const temasDoPeriodo = Object.values(temas).filter(
      (t) => t.frente === frenteId && meses.some((m) => t.periodo === `m${m}` || t.periodo.startsWith(`w${m}`))
    );
    const pecas = (await store.pecas(frenteId, de, ate)).map((p) => ({
      data: p.data,
      tipo: p.tipo,
      titulo: p.titulo,
      origem: p.origem || "",
    }));
    return NextResponse.json({
      modo: store.modo,
      frente: {
        id: frente.id,
        nome: frente.nome,
        perfil: frente.perfil,
        segmento: frente.segmento,
        tom: frente.tom,
        diretrizes: frente.diretrizes || "",
        metaStoriesDia: frente.metaStoriesDia || 0,
      },
      temas: temasDoPeriodo.map((t) => ({ periodo: t.periodo, tema: t.tema, pautas: t.pautas })),
      pecas,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao ler a Central." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const erro = autorizado(req);
  if (erro) return NextResponse.json({ error: erro }, { status: 401 });

  let body: { frente?: string; stories?: Record<string, unknown>[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }
  const frenteId = txt(body.frente, 150);
  const lista = Array.isArray(body.stories) ? body.stories.slice(0, 120) : [];
  if (!frenteId || lista.length === 0) {
    return NextResponse.json({ error: "Envie { frente, stories: [...] }." }, { status: 400 });
  }

  const agora = Date.now().toString(36);
  const novas: Peca[] = [];
  lista.forEach((s, i) => {
    const data = txt(s.data, 10);
    if (!DATA_RE.test(data)) return;
    const funcao = FUNCOES.find((f) => f.toLowerCase() === txt(s.funcao, 30).trim().toLowerCase()) || "";
    const st = (s.sticker || {}) as Record<string, unknown>;
    const tipoSticker = STICKERS.includes(st.tipo as TipoSticker) ? (st.tipo as TipoSticker) : "nenhum";
    const midia = s.midia === "arte" ? "arte" : s.midia === "gravacao" ? "gravacao" : undefined;
    const p: Peca = {
      id: `n8n${agora}${i.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      frente: frenteId,
      tipo: "Story",
      titulo: txt(s.titulo, 200) || `Story ${i + 1}`,
      data,
      status: "Ideia",
      funcao,
      notas: txt(s.notas, 2000),
      roteiro: txt(s.roteiro, 5000),
      horario: /^\d{2}:\d{2}$/.test(txt(s.horario, 5)) ? txt(s.horario, 5) : undefined,
      sticker: { tipo: tipoSticker, texto: txt(st.texto, 1000) },
      obs: txt(s.obs, 500) || undefined,
      origem: "n8n",
    };
    if (midia) p.midia = midia;
    // Firestore não aceita undefined
    novas.push(JSON.parse(JSON.stringify(p)));
  });

  if (novas.length === 0) return NextResponse.json({ error: "Nenhum story com data válida." }, { status: 400 });

  try {
    const store = await abrirStore();
    if (!(await store.frente(frenteId))) {
      return NextResponse.json({ error: `Frente "${frenteId}" não encontrada.` }, { status: 404 });
    }
    const datas = Array.from(new Set(novas.map((p) => p.data)));
    const removidas = await store.substituir(frenteId, datas, novas);
    return NextResponse.json({
      ok: true,
      modo: store.modo,
      adicionadas: novas.length,
      substituidas: removidas,
      por_dia: datas.sort().map((d) => `${d}: ${novas.filter((p) => p.data === d).length}`),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao gravar na Central." }, { status: 500 });
  }
}
