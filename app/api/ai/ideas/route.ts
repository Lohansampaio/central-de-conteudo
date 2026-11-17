import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { verifyServerAuth } from "@/lib/serverAuth";

const BASE_INSTRUCTION = `Você ajuda Lohan Sampaio, criador de conteúdo de Salvador (BA), a planejar conteúdo para Instagram e LinkedIn. Escreva em português do Brasil, direto e natural, sem clichês de marketing. Funções do funil: Atrair (alcançar gente nova), Qualificar (autoridade, explicar), Conectar (identificação, confiança), Vender (oferta, chamada para ação), Comunidade (interação, senso de grupo). Em frentes de pauta social (comunidade LGBTQIAPN+, time de futebol de homens trans), trate as pessoas como protagonistas, com respeito e sem estereótipos.`;

interface IdeaRequestPayload {
  frente: {
    id: string;
    nome: string;
    categoria: string;
    perfil: string;
    segmento: string;
    tom: string;
    metaPosts: number;
    metaStories: number;
    diretrizes?: string;
  };
  temaAtual: string;
  pautasAtuais: string;
  periodoNome: string;
  datasProximas: { data: string; nome: string }[];
  recentes: string[];
  abertas: string[];
  descartadas?: string[];
  quantidade: number;
}

async function generateIdeasWithClaude(
  prompt: string,
  anthropicKey: string,
  modelName: string
) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": anthropicKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: modelName,
      max_tokens: 1500,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erro na API da Anthropic (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const textBlock = (data.content || []).find(
    (b: { type: string; text?: string }) => b.type === "text"
  );
  const rawText = textBlock?.text || "{}";
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
  return Array.isArray(parsed.ideias) ? parsed.ideias : [];
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as IdeaRequestPayload;
    if (!body || !body.frente) {
      return NextResponse.json(
        { error: "Dados da frente são obrigatórios." },
        { status: 400 }
      );
    }

    const headerGeminiKey = req.headers.get("x-gemini-api-key")?.trim() || "";
    const headerAnthropicKey =
      req.headers.get("x-anthropic-api-key")?.trim() || "";

    // Se a requisição NÃO enviou uma chave própria do usuário no cabeçalho e vai usar a chave do servidor,
    // exige verificação estrita do token de login do Firebase!
    if (!headerGeminiKey && !headerAnthropicKey) {
      const authCheck = await verifyServerAuth(req);
      if (!authCheck.ok) {
        return NextResponse.json(
          { error: authCheck.error },
          { status: authCheck.status }
        );
      }
    }

    const providerPref = (
      req.headers.get("x-ai-provider") ||
      process.env.AI_PROVIDER ||
      "auto"
    ).toLowerCase();

    const geminiKey =
      headerGeminiKey ||
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      "";

    const anthropicKey =
      headerAnthropicKey || process.env.ANTHROPIC_API_KEY || "";

    const geminiModel =
      req.headers.get("x-gemini-model")?.trim() ||
      process.env.GEMINI_MODEL ||
      "gemini-4-hydrogen";

    const anthropicModel =
      req.headers.get("x-anthropic-model")?.trim() ||
      process.env.ANTHROPIC_MODEL ||
      "claude-sonnet-4-5";

    const useClaude =
      (providerPref === "claude" && Boolean(anthropicKey)) ||
      (providerPref === "auto" && !geminiKey && Boolean(anthropicKey));

    if (!useClaude && !geminiKey) {
      return NextResponse.json(
        {
          error:
            "A IA não está conectada. Configure sua chave do Gemini ou do Claude em ⚙️ Config (ou nas variáveis da Vercel) para gerar ideias reais.",
          code: "AI_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const f = body.frente;
    const n = Math.max(3, Math.min(6, body.quantidade || 4));
    const datasStr =
      body.datasProximas && body.datasProximas.length > 0
        ? `\nDatas comemorativas próximas que importam para esta frente (planeje com antecedência: aquecimento, dia e repercussão): ${body.datasProximas
            .map((x) => `${x.data.slice(8)}/${x.data.slice(5, 7)} ${x.nome}`)
            .join("; ")}.`
        : "";

    const prompt = `${BASE_INSTRUCTION}

Frente: ${f.nome} (${f.categoria})${f.perfil ? `, perfil ${f.perfil}` : ""}.
Segmento: ${f.segmento || "-"}.
Tom de voz: ${f.tom || "-"}.
Tema atual (${body.periodoNome}): ${body.temaAtual || "não definido"}.${
      body.pautasAtuais ? `\nPautas: ${body.pautasAtuais.replace(/\n/g, "; ")}` : ""
    }
Metas por semana: ${f.metaPosts || 0} conteúdos de feed, ${f.metaStories || 0} stories.${
      f.diretrizes ? `\nInstruções específicas desta frente: ${f.diretrizes}` : ""
    }${datasStr}

Já publicadas ou planejadas (não repita):
${body.recentes?.length ? body.recentes.map((r) => `- ${r}`).join("\n") : "- nenhuma"}
Ideias já na caixa (não repita):
${body.abertas?.length ? body.abertas.map((a) => `- ${a}`).join("\n") : "- nenhuma"}
Ideias reprovadas/descartadas pelo Lohan (evite esta abordagem):
${body.descartadas?.length ? body.descartadas.map((d) => `- ${d}`).join("\n") : "- nenhuma"}

Gere ${n} ideias de conteúdo novas para esta frente, ligadas ao tema atual e às datas comemorativas próximas quando houver, seguindo as instruções da frente, variando formato e função no funil. Responda só com JSON no formato:
{"ideias":[{"titulo":"até 90 caracteres","descricao":"2 a 3 frases: o que mostrar e por que funciona","tipo":"Post|Carrossel|Reels|Story|Arte|Artigo","funcao":"Atrair|Qualificar|Conectar|Vender|Comunidade","data":"AAAA-MM-DD sugerida, opcional, use quando a ideia for de uma data comemorativa"}]}`;

    if (useClaude) {
      const ideiasClaude = await generateIdeasWithClaude(
        prompt,
        anthropicKey,
        anthropicModel
      );
      return NextResponse.json({
        mode: "LIVE_CLAUDE",
        provider: "claude",
        ideias: ideiasClaude,
      });
    }

    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const interaction = await ai.interactions.create({
      model: geminiModel,
      input: prompt,
      response_format: {
        type: "object",
        properties: {
          ideias: {
            type: "array",
            items: {
              type: "object",
              properties: {
                titulo: { type: "string" },
                descricao: { type: "string" },
                tipo: {
                  type: "string",
                  enum: ["Post", "Carrossel", "Reels", "Story", "Arte", "Artigo"],
                },
                funcao: {
                  type: "string",
                  enum: ["Atrair", "Qualificar", "Conectar", "Vender", "Comunidade"],
                },
                data: { type: "string" },
              },
              required: ["titulo", "descricao", "tipo", "funcao"],
            },
          },
        },
        required: ["ideias"],
      },
    });

    const rawText = interaction.output_text || "{}";
    const cleaned = rawText.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned);

    return NextResponse.json({
      mode: "LIVE_GEMINI",
      provider: "ia",
      ideias: Array.isArray(parsed.ideias) ? parsed.ideias : [],
    });
  } catch (error: unknown) {
    console.error("Erro em /api/ai/ideas:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível gerar ideias com a IA agora.",
      },
      { status: 500 }
    );
  }
}
