import { Peca, Frente, TipoSticker, AnexoPeca } from "@/lib/types";

export const STICKERS: [TipoSticker, string][] = [
  ["nenhum", "Sem sticker"],
  ["enquete", "Enquete"],
  ["caixinha", "Caixa de pergunta"],
  ["quiz", "Quiz"],
  ["link", "Link"],
  ["contagem", "Contagem regressiva"],
  ["outro", "Outro"],
];

export const stickerLabel = (t?: TipoSticker) =>
  STICKERS.find((s) => s[0] === t)?.[1] || "Sem sticker";

const HORA_NO_TITULO = /^(\d{2}:\d{2})\s*·\s*(.+)$/;

/** Horário do story (campo próprio ou "09:00 · Título", formato antigo do n8n). */
export const horarioDe = (p: Peca) => p.horario || HORA_NO_TITULO.exec(p.titulo)?.[1] || "";

/** Título sem o horário na frente. */
export const tituloDe = (p: Peca) => (p.horario || !HORA_NO_TITULO.test(p.titulo) ? p.titulo : HORA_NO_TITULO.exec(p.titulo)![2]);

/** Ordena stories pelo horário (sem horário vai para o fim). */
export const byHorario = (a: Peca, b: Peca) =>
  (horarioDe(a) || "99:99").localeCompare(horarioDe(b) || "99:99") ||
  a.titulo.localeCompare(b.titulo);

/** Story como o time vê no Player: sem notas internas, IA ou métricas. */
export interface StoryPublico {
  id: string;
  horario?: string;
  titulo: string;
  midia?: "gravacao" | "arte";
  fala?: string;
  sticker?: { tipo: TipoSticker; texto?: string };
  obs?: string;
  postado: boolean;
  midiaUrl?: string; // imagem (data URL pequena) ou link externo
  midiaTipo?: "imagem" | "video" | "link";
}

export interface CompartilhamentoDoc {
  uid: string;
  frenteId: string;
  frenteNome: string;
  perfil: string;
  cor: string;
  atualizadoEm: string;
  dias: Record<string, StoryPublico[]>; // "YYYY-MM-DD" -> stories em ordem
}

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Escolhe o arquivo que o Player mostra: imagem, vídeo ou link. */
export function midiaPrincipal(anexos?: AnexoPeca[]): Pick<StoryPublico, "midiaUrl" | "midiaTipo"> {
  const list = anexos || [];
  const vid = list.find((a) => a.tipo === "video");
  const img = list.find((a) => a.tipo === "imagem");
  const link = list.find((a) => a.tipo === "link");
  if (vid) return { midiaUrl: vid.url, midiaTipo: "video" };
  if (img) return { midiaUrl: img.url, midiaTipo: "imagem" };
  if (link) return { midiaUrl: link.url, midiaTipo: "link" };
  return {};
}

export function storyPublico(p: Peca, limiteDataUrl = Infinity): StoryPublico {
  const m = midiaPrincipal(p.anexos);
  // Arquivos embutidos muito grandes não cabem no documento compartilhado da nuvem
  if (m.midiaUrl && m.midiaUrl.startsWith("data:") && m.midiaUrl.length > limiteDataUrl) {
    delete m.midiaUrl;
  }
  return {
    id: p.id,
    horario: horarioDe(p) || undefined,
    titulo: tituloDe(p),
    midia: p.midia,
    fala: p.roteiro,
    sticker: p.sticker && p.sticker.tipo !== "nenhum" ? p.sticker : undefined,
    obs: p.obs,
    postado: p.status === "Postado",
    ...m,
  };
}

/**
 * Monta o documento do Player do time: stories da frente de ontem até daqui a 13 dias.
 * Na nuvem o documento tem limite de ~1 MB, então imagens embutidas grandes ficam de fora
 * (o card avisa) e vídeos devem ser anexados como link (Google Drive etc.).
 */
export function montarCompartilhamento(
  uid: string,
  frente: Frente,
  pecas: Peca[],
  hoje = new Date()
): CompartilhamentoDoc {
  const ini = new Date(hoje);
  ini.setDate(ini.getDate() - 1);
  const fim = new Date(hoje);
  fim.setDate(fim.getDate() + 13);
  const a = fmt(ini);
  const b = fmt(fim);

  const stories = pecas
    .filter((p) => p.frente === frente.id && p.tipo === "Story" && p.data >= a && p.data <= b)
    .sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : byHorario(x, y)));

  const dias: Record<string, StoryPublico[]> = {};
  let orcamento = 700_000; // bytes para mídia embutida no documento
  for (const p of stories) {
    const sp = storyPublico(p);
    if (sp.midiaUrl?.startsWith("data:")) {
      if (sp.midiaUrl.length > orcamento) delete sp.midiaUrl;
      else orcamento -= sp.midiaUrl.length;
    }
    (dias[p.data] ||= []).push(JSON.parse(JSON.stringify(sp)));
  }

  return {
    uid,
    frenteId: frente.id,
    frenteNome: frente.nome,
    perfil: frente.perfil || "",
    cor: frente.cor || "#059669",
    atualizadoEm: new Date().toISOString(),
    dias,
  };
}

export const novoCodigo = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)))
    .map((n) => "abcdefghijkmnpqrstuvwxyz23456789"[n % 32])
    .join("");
