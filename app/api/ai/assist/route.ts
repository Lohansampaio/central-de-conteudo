import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { verifyServerAuth } from "@/lib/serverAuth";

const BASE_INSTRUCTION = `Você é o copiloto editorial de Lohan Sampaio, criador de conteúdo e instrutor de Salvador (BA). Escreva sempre em português do Brasil, direto, humano, natural e sem clichês de marketing ou frases robóticas de IA ("No mundo acelerado de hoje", "Descubra como", etc.). Respeite rigorosamente o tom de voz e o segmento de cada frente.`;

async function callModelText(
  prompt: string,
  opts: {
    useClaude: boolean;
    geminiKey: string;
    anthropicKey: string;
    geminiModel: string;
    anthropicModel: string;
    jsonMode?: boolean;
  }
): Promise<string> {
  if (opts.useClaude) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": opts.anthropicKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: opts.anthropicModel,
        max_tokens: 2500,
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

  const ai = new GoogleGenAI({ apiKey: opts.geminiKey });
  const interaction = await ai.interactions.create({
    model: opts.geminiModel,
    input: prompt,
  });
  return (interaction.output_text || "").trim();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;

    const headerGeminiKey = req.headers.get("x-gemini-api-key")?.trim() || "";
    const headerAnthropicKey =
      req.headers.get("x-anthropic-api-key")?.trim() || "";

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
            "A IA não está conectada. Configure sua chave do Gemini ou do Claude em ⚙️ Config.",
          code: "AI_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const modelOpts = {
      useClaude,
      geminiKey,
      anthropicKey,
      geminiModel,
      anthropicModel,
    };

    // 1. PACOTE COMPLETO DA PEÇA (Roteiro + Arte + Legenda de uma só vez)
    if (action === "full_pack") {
      const { frente, peca, temaAtual, pautasAtuais, periodoNome } = body;
      const prompt = `${BASE_INSTRUCTION}

Frente: ${frente.nome} (${frente.categoria})${frente.perfil ? `, perfil ${frente.perfil}` : ""}.
Segmento: ${frente.segmento || "-"}.
Tom de voz: ${frente.tom || "-"}.
${frente.diretrizes ? `Diretrizes da frente: ${frente.diretrizes}` : ""}
Tema do período (${periodoNome}): ${temaAtual || "não definido"}.
${pautasAtuais ? `Pautas: ${pautasAtuais}` : ""}

Peça a produzir:
- Formato: ${peca.tipo}
- Título / Ideia: "${peca.titulo}"
- Função no funil: ${peca.funcao || "Engajar"}
${peca.notas ? `- Notas do Lohan: ${peca.notas}` : ""}

Gere o pacote completo e coerente desta peça respondendo APENAS com um objeto JSON válido no formato:
{
  "roteiro": "Roteiro completo adequado ao formato (${peca.tipo}): se Reels, gancho 3s + cenas numeradas + fala; se Carrossel, texto slide a slide (1 a 7); se Story, sequência tela a tela com stickers; se Artigo/Post, texto estruturado.",
  "promptArte": "1) Texto que vai na capa/arte, 2) Ideia visual e composição, 3) Cores/tipografia, 4) Prompt de imagem detalhado em inglês.",
  "legenda": "Legenda pronta para postar com primeira linha forte, desenvolvimento natural, chamada para ação ligada a ${peca.funcao || "interação"} e 3 a 5 hashtags."
}`;

      const raw = await callModelText(prompt, modelOpts);
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
      return NextResponse.json({
        roteiro: String(parsed.roteiro || ""),
        promptArte: String(parsed.promptArte || ""),
        legenda: String(parsed.legenda || ""),
      });
    }

    // 2. REFINAR / AJUSTAR UM TEXTO EXISTENTE COM INSTRUÇÃO RÁPIDA
    if (action === "refine") {
      const { frente, peca, campo, textoAtual, instrucao } = body;
      const prompt = `${BASE_INSTRUCTION}

Frente: ${frente.nome} (Tom: ${frente.tom || "natural e direto"}).
Peça: ${peca.tipo} "${peca.titulo}" (Função: ${peca.funcao || "geral"}).
Campo sendo editado: ${campo}.

Texto atual:
"""
${textoAtual || "(vazio — crie a partir do título e da instrução)"}
"""

Pedido de ajuste do Lohan: "${instrucao}"

Reescreva o texto aplicando exatamente o pedido acima, mantendo o tom de voz da frente. Entregue APENAS o novo texto pronto, sem explicações antes ou depois.`;

      const text = await callModelText(prompt, modelOpts);
      return NextResponse.json({ text });
    }

    // 3. ADAPTAR / MULTIPLICAR PEÇA PARA OUTRA FRENTE OU FORMATO (CROSS-POST)
    if (action === "repurpose") {
      const { pecaOrigem, frenteOrigem, frenteDestino, formatoDestino } = body;
      const prompt = `${BASE_INSTRUCTION}

Você vai adaptar um conteúdo da frente "${frenteOrigem.nome}" para ser publicado na frente "${frenteDestino.nome}" no formato "${formatoDestino}".

CONTEÚDO ORIGINAL (${frenteOrigem.nome} · ${pecaOrigem.tipo}):
- Título: ${pecaOrigem.titulo}
- Notas: ${pecaOrigem.notas || "-"}
- Roteiro/Texto original: ${pecaOrigem.roteiro || "-"}

FRENTE DE DESTINO (${frenteDestino.nome}):
- Perfil: ${frenteDestino.perfil || "-"}
- Segmento: ${frenteDestino.segmento || "-"}
- Tom de voz: ${frenteDestino.tom || "-"}
- Diretrizes: ${frenteDestino.diretrizes || "-"}
- Novo formato desejado: ${formatoDestino}

Adapte o ângulo, a linguagem e a estrutura para o público e o tom de voz de "${frenteDestino.nome}". Responda APENAS com um JSON válido no formato:
{
  "titulo": "Novo título adaptado (até 90 caracteres)",
  "funcao": "Atrair|Qualificar|Conectar|Vender|Comunidade",
  "notas": "Resumo de como o ângulo foi adaptado para esta frente",
  "roteiro": "Roteiro/texto completo já pronto no formato ${formatoDestino}",
  "legenda": "Legenda pronta adaptada para ${frenteDestino.nome}"
}`;

      const raw = await callModelText(prompt, modelOpts);
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
      return NextResponse.json(parsed);
    }

    // 4. SUGERIR TEMA E PAUTAS DA SEMANA/MÊS PARA UMA FRENTE
    if (action === "suggest_theme") {
      const { frente, periodoNome, datasProximas, recentes } = body;
      const datasStr =
        datasProximas && datasProximas.length > 0
          ? `Datas comemorativas próximas: ${datasProximas
              .map((d: { data: string; nome: string }) => `${d.data.slice(8)}/${d.data.slice(5, 7)} ${d.nome}`)
              .join("; ")}.`
          : "";

      const prompt = `${BASE_INSTRUCTION}

Frente: ${frente.nome} (${frente.categoria}).
Segmento: ${frente.segmento || "-"}.
Tom de voz: ${frente.tom || "-"}.
${frente.diretrizes ? `Diretrizes: ${frente.diretrizes}` : ""}
Período: ${periodoNome}.
${datasStr}
Peças recentes (para dar continuidade sem repetir):
${recentes?.length ? recentes.map((r: string) => `- ${r}`).join("\n") : "- nenhuma"}

Sugira um Tema central forte para este período (${periodoNome}) e de 3 a 4 pautas práticas (uma por linha). Responda APENAS com JSON válido:
{
  "tema": "Frase curta e clara definindo o tema do período",
  "pautas": "Pauta 1\\nPauta 2\\nPauta 3\\nPauta 4"
}`;

      const raw = await callModelText(prompt, modelOpts);
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
      return NextResponse.json({
        tema: String(parsed.tema || ""),
        pautas: String(parsed.pautas || ""),
      });
    }

    // 5. COMANDO LIVRE / DESPEJO DE ROTINA (Organiza Peças, Ideias e Temas automaticamente)
    if (action === "command") {
      const {
        mensagem,
        hoje,
        cursor,
        frentes,
        temasAtuais,
        pecasRecentes,
        ideiasAbertas,
        datasProximas,
        historico,
      } = body;

      const frentesResumo = (frentes || [])
        .map(
          (f: Record<string, unknown>) =>
            `- ID: "${f.id}" | Nome: ${f.nome} (${f.categoria}) | Perfil: ${
              f.perfil || "-"
            } | Segmento: ${f.segmento || "-"} | Tom: ${
              f.tom || "-"
            } | Ritmo do tema: ${f.ritmoTema} | Metas/semana: ${
              f.metaPosts
            } feed, ${f.metaStories} stories${
              f.diretrizes ? ` | Diretrizes: ${f.diretrizes}` : ""
            }`
        )
        .join("\n");

      const temasResumo = (temasAtuais || [])
        .map(
          (t: Record<string, string>) =>
            `- Frente "${t.frente}" (${t.periodo}): Tema="${t.tema || "vazio"}" | Pautas="${(
              t.pautas || ""
            ).replace(/\n/g, "; ")}"`
        )
        .join("\n");

      const pecasResumo = (pecasRecentes || [])
        .map(
          (p: Record<string, string>) =>
            `- ID: "${p.id}" | Data: ${p.data} | Frente: "${p.frente}" | ${p.tipo} | Status: ${p.status} | Título: "${p.titulo}"`
        )
        .join("\n");

      const ideiasResumo = (ideiasAbertas || [])
        .map(
          (i: Record<string, string>) =>
            `- Frente: "${i.frente}" | ${i.tipo}: "${i.titulo}"`
        )
        .join("\n");

      const datasResumo = (datasProximas || [])
        .map(
          (d: Record<string, string>) =>
            `- ${d.data}: ${d.nome} (frente: ${d.frente})`
        )
        .join("\n");

      const histResumo = Array.isArray(historico) && historico.length > 0
        ? `\nHistórico recente desta conversa:\n` +
          historico
            .slice(-6)
            .map((h: { role: string; text: string }) => `${h.role === "user" ? "Lohan" : "Assistente"}: ${h.text}`)
            .join("\n")
        : "";

      const prompt = `${BASE_INSTRUCTION}

Você é o organizador central da Central de Conteúdo do Lohan.
O Lohan vai te mandar um comando livre, um despejo do que aconteceu na semana dele, um briefing de cliente ou um pedido de ajuste no calendário.
Sua missão é interpretar o que ele disse e ORGANIZAR TUDO diretamente no banco de dados (criando ou atualizando peças no calendário, definindo temas/pautas das frentes e adicionando ideias na caixa de ideias quando fizer sentido).

DATA DE HOJE: ${hoje}
SEMANA/PERÍODO SENDO VISTO NA TELA: ${cursor}

FRENTES DISPONÍVEIS (use sempre o campo ID exato no JSON):
${frentesResumo}

TEMAS ATUAIS DO PERÍODO:
${temasResumo || "- nenhum tema definido ainda"}

PEÇAS JÁ NO CALENDÁRIO PRÓXIMO:
${pecasResumo || "- nenhuma peça"}

IDEIAS JÁ NA CAIXA:
${ideiasResumo || "- nenhuma ideia"}

DATAS COMEMORATIVAS PRÓXIMAS:
${datasResumo || "- nenhuma"}
${histResumo}

MENSAGEM DO LOHAN AGORA:
"""
${mensagem}
"""

REGRAS IMPORTANTES:
1. Use APENAS os IDs de frentes que existem na lista acima.
2. Formatos permitidos em "tipo": "Post", "Carrossel", "Reels", "Story", "Arte", "Artigo".
3. Status permitidos em "status": "Ideia", "Roteiro", "Produção", "Aprovação", "Agendado", "Postado".
4. Funções permitidas em "funcao": "Atrair", "Qualificar", "Conectar", "Vender", "Comunidade".
5. Distribua as datas ("AAAA-MM-DD") de forma inteligente nos dias da semana a partir de ${cursor} (ou nas datas que o Lohan pedir).
6. Se o Lohan contar algo que viveu na semana (aulas, eventos, conquistas, projetos), já transforme isso em temas, peças agendadas e/ou ideias para as frentes que têm a ver com o assunto (ex.: conquista acadêmica/profissional pode render versão pessoal em "lohanakin" e versão profissional em "linkedin").
7. Se o Lohan pedir também o roteiro ou legenda de alguma peça, já preencha os campos "roteiro" e "legenda".

Responda APENAS com um objeto JSON válido neste formato exato:
{
  "resposta": "Sua resposta direta e amigável para o Lohan explicando o que você acabou de organizar/criar na Central",
  "temasAtualizados": [
    {
      "frente": "id_da_frente",
      "tema": "Tema definido para o período",
      "pautas": "Pauta 1\\nPauta 2\\nPauta 3"
    }
  ],
  "novasPecas": [
    {
      "frente": "id_da_frente",
      "tipo": "Reels|Carrossel|Post|Story|Arte|Artigo",
      "titulo": "Título claro da peça",
      "data": "AAAA-MM-DD",
      "status": "Ideia|Roteiro",
      "funcao": "Atrair|Qualificar|Conectar|Vender|Comunidade",
      "notas": "Contexto e direcionamento da peça",
      "roteiro": "Roteiro completo se solicitado ou vazio",
      "legenda": "Legenda se solicitada ou vazio"
    }
  ],
  "pecasAtualizadas": [
    {
      "id": "id_de_uma_peca_existente_se_for_alterar",
      "data": "AAAA-MM-DD opcional",
      "status": "Status opcional",
      "titulo": "Título opcional",
      "notas": "Notas opcionais",
      "roteiro": "Roteiro opcional"
    }
  ],
  "novasIdeias": [
    {
      "frente": "id_da_frente",
      "titulo": "Título da ideia",
      "descricao": "O que mostrar e por que funciona",
      "tipo": "Reels|Carrossel|Post|Story|Arte|Artigo",
      "funcao": "Atrair|Qualificar|Conectar|Vender|Comunidade",
      "data": "AAAA-MM-DD opcional"
    }
  ]
}`;

      const raw = await callModelText(prompt, modelOpts);
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
      return NextResponse.json({
        resposta: String(
          parsed.resposta || "Pronto! Organizei os itens na sua Central."
        ),
        temasAtualizados: Array.isArray(parsed.temasAtualizados)
          ? parsed.temasAtualizados
          : [],
        novasPecas: Array.isArray(parsed.novasPecas) ? parsed.novasPecas : [],
        pecasAtualizadas: Array.isArray(parsed.pecasAtualizadas)
          ? parsed.pecasAtualizadas
          : [],
        novasIdeias: Array.isArray(parsed.novasIdeias)
          ? parsed.novasIdeias
          : [],
      });
    }

    return NextResponse.json({ error: "Ação desconhecida." }, { status: 400 });
  } catch (error: unknown) {
    console.error("Erro em /api/ai/assist:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Erro ao executar o assistente de IA.",
      },
      { status: 500 }
    );
  }
}
