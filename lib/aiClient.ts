import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";

/**
 * Cliente de IA com resiliência:
 * - desabilita retries lentos internos do SDK (maxRetries: 0) para não estourar o timeout de 60s na Vercel;
 * - em 429 / cota diária esgotada, pula imediatamente para o próximo modelo reserva (sem perder tempo repetindo);
 * - em 503 / instabilidade momentânea, tenta 1 vez de novo rápido e depois passa para o próximo modelo;
 * - se houver chave do Claude, usa o Claude como última reserva (e vice-versa).
 *
 * Modelos reserva do Gemini: variável GEMINI_FALLBACK_MODELS (separados por vírgula).
 */

const DEFAULT_GEMINI_FALLBACKS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-argon",
];

// Tempo máximo gasto tentando (fica com folga abaixo do limite de 60s da função na Vercel)
const TIME_BUDGET_MS = 45_000;
const PER_CALL_TIMEOUT_MS = 22_000;
const RETRY_DELAY_MS = 1_000;

export interface AiOpts {
  useClaude: boolean;
  geminiKey: string;
  anthropicKey: string;
  geminiModel: string;
  anthropicModel: string;
  maxTokens?: number;
  /** Formato estruturado (só Gemini). Ignorado no Claude. */
  geminiResponseFormat?: Record<string, unknown>;
}

export interface AiResult {
  text: string;
  provider: "gemini" | "claude";
  model: string;
  /** true quando a resposta veio de um modelo reserva */
  usedFallback: boolean;
}

/** Erro amigável quando todos os modelos estão ocupados ou sem cota. */
export class AiBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiBusyError";
  }
}

type Candidate = { provider: "gemini" | "claude"; model: string };

function getGeminiFallbacks(): string[] {
  const env = process.env.GEMINI_FALLBACK_MODELS;
  if (env && env.trim()) {
    return env
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
  }
  return DEFAULT_GEMINI_FALLBACKS;
}

function errStatus(err: unknown): number | undefined {
  const e = err as { status?: unknown; code?: unknown };
  if (typeof e?.status === "number") return e.status;
  if (typeof e?.code === "number") return e.code;
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.match(/\b(4\d\d|5\d\d)\b/);
  return m ? Number(m[1]) : undefined;
}

/** Limite de cota / 429: não adianta insistir no mesmo modelo, pula direto para o próximo. */
function isQuotaOrRateLimit(err: unknown): boolean {
  const status = errStatus(err);
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /rate limit|resource_exhausted|quota|requests per day|too many requests/i.test(msg);
}

/** Provedor temporariamente ocupado ou instável (5xx / high demand): vale tentar 1x de novo e depois pular. */
function isTransientBusy(err: unknown): boolean {
  const status = errStatus(err);
  if (status && [408, 500, 502, 503, 504, 529].includes(status)) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /high demand|overloaded|unavailable|try again later|timeout|ECONNRESET|fetch failed/i.test(
    msg
  );
}

/** Modelo não existe ou não está liberado para a chave: pula direto para o próximo. */
function isModelUnavailable(err: unknown): boolean {
  const status = errStatus(err);
  if (status === 404) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /not found|is not supported|unknown model|invalid model|does not exist/i.test(msg);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callGemini(prompt: string, model: string, opts: AiOpts): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: opts.geminiKey });
  const interaction = await ai.interactions.create(
    {
      model,
      input: prompt,
      ...(opts.geminiResponseFormat ? { response_format: opts.geminiResponseFormat } : {}),
    } as Parameters<typeof ai.interactions.create>[0],
    {
      maxRetries: 0,
      timeout: PER_CALL_TIMEOUT_MS,
    }
  );
  return ((interaction as { output_text?: string }).output_text || "").trim();
}

async function callClaude(prompt: string, model: string, opts: AiOpts): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PER_CALL_TIMEOUT_MS);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": opts.anthropicKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens || 2500,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text();
      const error = new Error(`Erro na API da Anthropic (${res.status}): ${errText}`) as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
    const data = await res.json();
    const textBlock = (data.content || []).find(
      (b: { type: string; text?: string }) => b.type === "text"
    );
    return (textBlock?.text || "").trim();
  } finally {
    clearTimeout(timer);
  }
}

function buildCandidates(opts: AiOpts): Candidate[] {
  const gemini: Candidate[] = opts.geminiKey
    ? [opts.geminiModel, ...getGeminiFallbacks()]
        .filter((m, i, arr) => m && arr.indexOf(m) === i)
        .map((model) => ({ provider: "gemini" as const, model }))
    : [];
  const claude: Candidate[] = opts.anthropicKey
    ? [{ provider: "claude" as const, model: opts.anthropicModel }]
    : [];
  return opts.useClaude ? [...claude, ...gemini] : [...gemini, ...claude];
}

/**
 * Gera texto com failover rápido entre modelos reserva.
 * Lança AiBusyError se todos estiverem sem cota ou ocupados.
 */
export async function generateText(prompt: string, opts: AiOpts): Promise<AiResult> {
  const candidates = buildCandidates(opts);
  if (candidates.length === 0) {
    throw new Error("A IA não está conectada. Configure sua chave do Gemini ou do Claude em ⚙️ Config.");
  }

  const start = Date.now();
  const tried: string[] = [];
  let lastError: unknown = null;

  for (let i = 0; i < candidates.length; i++) {
    if (Date.now() - start > TIME_BUDGET_MS) break;
    const c = candidates[i];

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (Date.now() - start > TIME_BUDGET_MS) break;
      try {
        const text =
          c.provider === "gemini"
            ? await callGemini(prompt, c.model, opts)
            : await callClaude(prompt, c.model, opts);
        if (i > 0) {
          console.warn(`[IA] resposta veio do modelo reserva ${c.provider}/${c.model}`);
        }
        return { text, provider: c.provider, model: c.model, usedFallback: i > 0 };
      } catch (err) {
        lastError = err;
        if (isQuotaOrRateLimit(err)) {
          console.warn(
            `[IA] ${c.provider}/${c.model} atingiu limite/cota (429), pulando imediatamente para o próximo modelo.`
          );
          break; // pula direto sem repetir o mesmo modelo
        }
        if (isModelUnavailable(err)) {
          console.warn(`[IA] ${c.provider}/${c.model} indisponível para esta chave, pulando.`);
          break; // pula direto
        }
        if (isTransientBusy(err)) {
          console.warn(
            `[IA] ${c.provider}/${c.model} ocupado (tentativa ${attempt}):`,
            err instanceof Error ? err.message : err
          );
          if (attempt === 1) {
            await sleep(RETRY_DELAY_MS);
            continue;
          }
          break; // próximo modelo
        }
        throw err; // erro real (chave inválida, prompt, etc.)
      }
    }
    tried.push(`${c.model}`);
  }

  if (
    lastError &&
    !isQuotaOrRateLimit(lastError) &&
    !isTransientBusy(lastError) &&
    !isModelUnavailable(lastError)
  ) {
    throw lastError;
  }

  throw new AiBusyError(
    `Todos os modelos tentados estão sem cota ou ocupados agora (${tried.join(", ")}). Espere alguns minutos ou adicione uma chave reserva em ⚙️ Config.`
  );
}

/** Converte erros da IA em resposta HTTP amigável. */
export function aiErrorResponse(error: unknown, fallbackMsg: string, logTag: string) {
  console.error(`Erro em ${logTag}:`, error);
  if (error instanceof AiBusyError) {
    return NextResponse.json({ error: error.message, code: "AI_BUSY" }, { status: 503 });
  }
  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallbackMsg },
    { status: 500 }
  );
}
