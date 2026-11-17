# Central de Conteúdo — Lohan Akin

Aplicação web full-stack construída em **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Firebase (Auth + Firestore)** e **Google Gemini API (`@google/genai` — `gemini-4-hydrogen`)**, transformando o protótipo da Central de Conteúdo em uma plataforma real pronta para deploy na **Vercel**.

---

## Principais Funcionalidades

1. **Calendário Semanal e Mensal com Drag & Drop:**
   - Visualize as peças da semana ou do mês inteiro filtradas por categoria (`Pessoal`, `Projetos`, `Comercial`) ou por frente individual.
   - **Arraste e solte (Drag & Drop)** qualquer card de peça entre os dias da semana ou células do mês para reagendar instantaneamente.
   - Acompanhamento automático de metas de feed e stories por semana e por dia (ex.: Netgool Telecom), além de alertas automáticos de datas comemorativas próximas (`LGBTQIAPN+`, `Trans`, `Futebol`, `Raça e Direitos Humanos`, `Bahia e Salvador`).

2. **Geração de Ideias, Roteiros, Prompts de Arte e Legendas com Google Gemini (`gemini-4-hydrogen`):**
   - Rotas de servidor seguras (`/api/ai/ideas` e `/api/ai/deliverable`) usando o SDK oficial `@google/genai` (Interactions API).
   - Considera o segmento, tom de voz, tema da semana/mês, diretrizes específicas da frente e datas comemorativas dos próximos 60 dias.

3. **Upload de Arquivos, Artes e Referências Visuais nas Peças:**
   - Anexe imagens (com compressão automática e miniatura na capa do card no calendário), PDFs ou links externos (Google Drive, Figma, referências de Reels) diretamente dentro de cada peça.

4. **Aba de Métricas Desbloqueada e Interativa:**
   - Painel global e por frente com Seguidores, Alcance (30d), Taxa de Engajamento (%), Views de Stories e Cliques em Links.
   - Análise automática de distribuição por formato (`Reels`, `Carrossel`, `Story`, `Post`, `Arte`, `Artigo`), equilíbrio do funil (`Atrair`, `Qualificar`, `Conectar`, `Vender`, `Comunidade`) e registro de resultados pós-publicação em cada peça.

5. **Sincronização Híbrida (Firebase Firestore + Modo Local + Backup JSON) e Proteção de Acesso:**
   - Funciona imediatamente em **Modo Local (`localStorage`)** sem exigir configuração prévia.
   - Quando as variáveis `NEXT_PUBLIC_FIREBASE_*` estão configuradas, sincroniza em tempo real (`onSnapshot`) com o Cloud Firestore protegido por regras de segurança (`firestore.rules`) e login via Google ou E-mail/Senha.
   - Suporta também **PIN de bloqueio rápido** e exportação/importação de backup `.json` em **⚙️ Config**.

---

## Como Executar Localmente

1. Acesse a pasta do projeto:
   ```bash
   cd C:\Users\Lohan\.gemini\antigravity\scratch\central-de-conteudo
   ```
2. Instale as dependências:
   ```bash
   npm install
   ```
3. (Opcional) Copie `.env.example` para `.env.local` e adicione sua `GEMINI_API_KEY` e credenciais do Firebase:
   ```bash
   cp .env.example .env.local
   ```
   *(Você também pode colar sua chave `GEMINI_API_KEY` diretamente no botão **⚙️ Config** dentro da interface!)*
4. Rode o servidor de desenvolvimento:
   ```bash
   npm run dev
   ```
5. Abra `http://localhost:3000` no navegador.
