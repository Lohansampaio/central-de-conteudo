import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { verifyServerAuth } from "@/lib/serverAuth";

const BASE_INSTRUCTION = `Você ajuda Lohan Sampaio, criador de conteúdo de Salvador (BA), a planejar conteúdo para Instagram e LinkedIn. Escreva em português do Brasil, direto e natural, sem clichês de marketing. Funções do funil: Atrair (alcançar gente nova), Qualificar (autoridade, explicar), Conectar (identificação, confiança), Vender (oferta, chamada para ação), Comunidade (interação, senso de grupo). Em frentes de pauta social (comunidade LGBTQIAPN+, time de futebol de homens trans), trate as pessoas como protagonistas, com respeito e sem estereótipos.`;

const ENTREGA_INSTRUCAO: Record<string, (tipo: string) => string> = {
  roteiro: (tipo: string) =>
    ({
      Story:
        "a sequência de stories, tela a tela: para cada tela diga se é gravação ou arte, a fala ou o texto na tela, e o sticker se houver (enquete, caixa de pergunta, link, contagem)",
      Reels:
        "o roteiro do vídeo: gancho nos 3 primeiros segundos, cenas numeradas com o que aparece e a fala, texto na tela e chamada final. Duração alvo de 30 a 60 segundos",
      Carrossel:
        "o texto de cada slide do carrossel (capa com gancho forte, 5 a 8 slides, último com chamada para ação)",
      Post: "o texto da arte (título e apoio curto) e a ideia de composição",
      Arte: "o texto da arte (título e apoio curto) e a ideia de composição",
      Artigo:
        "o texto completo do post do LinkedIn, com abertura forte, desenvolvimento em parágrafos curtos e fechamento com pergunta",
    }[tipo] || "o roteiro completo da peça"),
  promptArte: () =>
    "um briefing de arte: 1) texto que vai na arte, 2) composição e hierarquia, 3) paleta e tipografia sugeridas, 4) um prompt de imagem em inglês, detalhado, pronto para colar num gerador de imagem (sem texto escrito dentro da imagem)",
  legenda: () =>
    "a legenda do post: primeira linha que prende, corpo curto, chamada para ação ligada à função no funil e de 3 a 6 hashtags relevantes. Para LinkedIn, sem hashtags em excesso",
};

async function generateDeliverableWithClaude(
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
      max_tokens: 2000,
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
  return (textBlock?.text || "").trim();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      frente,
      peca,
      campo,
      temaAtual,
      pautasAtuais,
      periodoNome,
      datasProximas,
    } = body;

    if (!frente || !peca || !campo || !ENTREGA_INSTRUCAO[campo]) {
      return NextResponse.json(
        { error: "Parâmetros inválidos para geração de entrega." },
        { status: 400 }
      );
    }

    const headerGeminiKey = req.headers.get("x-gemini-api-key")?.trim() || "";
    const headerAnthropicKey =
      req.headers.get("x-anthropic-api-key")?.trim() || "";

    // Protege as chaves do servidor exigindo token Firebase válido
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
            "A IA não está conectada. Configure sua chave do Gemini ou do Claude em ⚙️ Config (ou nas variáveis da Vercel) para gerar roteiros, prompts e legendas.",
          code: "AI_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const datasStr =
      datasProximas && datasProximas.length > 0
        ? `\nDatas comemorativas próximas que importam para esta frente: ${datasProximas
            .map(
              (x: { data: string; nome: string }) =>
                `${x.data.slice(8)}/${x.data.slice(5, 7)} ${x.nome}`
            )
            .join("; ")}.`
        : "";

    const prompt = `${BASE_INSTRUCTION}

Frente: ${frente.nome} (${frente.categoria})${frente.perfil ? `, perfil ${frente.perfil}` : ""}.
Segmento: ${frente.segmento || "-"}.
Tom de voz: ${frente.tom || "-"}.
Tema atual (${periodoNome}): ${temaAtual || "não definido"}.${
      pautasAtuais ? `\nPautas: ${String(pautasAtuais).replace(/\n/g, "; ")}` : ""
    }
Metas por semana: ${frente.metaPosts || 0} conteúdos de feed, ${frente.metaStories || 0} stories.${
      frente.diretrizes ? `\nInstruções específicas desta frente: ${frente.diretrizes}` : ""
    }${datasStr}

Peça: ${peca.tipo} "${peca.titulo}". Função no funil: ${peca.funcao || "não definida"}. Data: ${peca.data}.
${peca.notas ? `Notas do Lohan: ${peca.notas}` : ""}
${campo !== "roteiro" && peca.roteiro ? `Roteiro já aprovado:\n${peca.roteiro}` : ""}

Escreva ${ENTREGA_INSTRUCAO[campo](peca.tipo)}. Entregue só o conteúdo, em texto simples com quebras de linha, sem comentários antes ou depois.`;

    if (useClaude) {
      const textClaude = await generateDeliverableWithClaude(
        prompt,
        anthropicKey,
        anthropicModel
      );
      return NextResponse.json({
        mode: "LIVE_CLAUDE",
        provider: "claude",
        text: textClaude,
      });
    }

    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const interaction = await ai.interactions.create({
      model: geminiModel,
      input: prompt,
    });

    const text = (interaction.output_text || "").trim();
    return NextResponse.json({
      mode: "LIVE_GEMINI",
      provider: "ia",
      text,
    });
  } catch (error: unknown) {
    console.error("Erro em /api/ai/deliverable:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível gerar o conteúdo com a IA agora.",
      },
      { status: 500 }
    );
  }
}
