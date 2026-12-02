export type TipoPeca = "Post" | "Carrossel" | "Reels" | "Story" | "Arte" | "Artigo";
export type StatusPeca = "Ideia" | "Roteiro" | "Produção" | "Aprovação" | "Agendado" | "Postado";
export type FuncaoFunil = "Atrair" | "Qualificar" | "Conectar" | "Vender" | "Comunidade" | "";
export type CategoriaFrente = "Pessoal" | "Projetos" | "Comercial";
export type RitmoTema = "semana" | "mes";

export interface MetricaFrenteSnapshot {
  seguidores: number;
  alcance: number;
  engajamento: number; // ex: 4.8 (%)
  viewsStories: number;
  cliquesLink?: number;
  atualizadoEm?: string;
}

export interface Frente {
  id: string;
  nome: string;
  categoria: CategoriaFrente;
  perfil: string;
  segmento: string;
  tom: string;
  cor: string;
  metaPosts: number;
  metaStories: number;
  metaStoriesDia: number;
  ritmoTema: RitmoTema;
  ordem: number;
  diretrizes?: string;
  datas?: string[];
  metricas?: MetricaFrenteSnapshot;
  compartilhamento?: string; // código do link do Player do time (vazio = não compartilhado)
}

export interface AnexoPeca {
  id: string;
  nome: string;
  tipo: "imagem" | "video" | "documento" | "link";
  mimeType?: string;
  url: string; // data URL (comprimida), link externo ou URL do Storage
  tamanhoBytes?: number;
  criadoEm: string;
}

export interface MetricaPeca {
  alcance?: number;
  curtidas?: number;
  comentarios?: number;
  compartilhamentos?: number;
  salvamentos?: number;
  linkPost?: string;
}

export type MidiaStory = "gravacao" | "arte";
export type TipoSticker = "nenhum" | "enquete" | "caixinha" | "quiz" | "link" | "contagem" | "outro";

export interface StickerStory {
  tipo: TipoSticker;
  texto?: string; // pergunta, opções (uma por linha), link ou texto do sticker
}

export interface Peca {
  id: string;
  // Campos de Story (usados na Lista do dia e no Player do time)
  horario?: string; // "HH:MM"
  midia?: MidiaStory;
  sticker?: StickerStory;
  obs?: string; // observação para quem vai postar
  postadoEm?: string; // ISO
  frente: string;
  tipo: TipoPeca;
  titulo: string;
  data: string; // YYYY-MM-DD
  status: StatusPeca;
  notas: string;
  funcao: FuncaoFunil;
  roteiro?: string;
  promptArte?: string;
  legenda?: string;
  origem?: string;
  ideia?: string;
  anexos?: AnexoPeca[];
  metricasPeca?: MetricaPeca;
}

export interface TemaPeriodo {
  id?: string;
  frente: string;
  periodo: string; // ex: "w2026-11-16" ou "m2026-11"
  tema: string;
  pautas: string;
}

export interface Ideia {
  id: string;
  frente: string;
  titulo: string;
  descricao: string;
  tipo: TipoPeca;
  funcao: FuncaoFunil;
  origem: "claude" | "ia" | "lohan" | string;
  status: "nova" | "aprovada" | "descartada";
  criadoEm: string;
  data?: string;
  peca?: string;
  aprovadaEm?: string;
}

export interface AppStateData {
  frentes: Frente[];
  pecas: Peca[];
  ideias: Ideia[];
  temas: Record<string, TemaPeriodo>;
}

export const TIPOS: TipoPeca[] = ["Post", "Carrossel", "Reels", "Story", "Arte", "Artigo"];
export const STATUS: StatusPeca[] = ["Ideia", "Roteiro", "Produção", "Aprovação", "Agendado", "Postado"];

export const SCOL: Record<StatusPeca, string> = {
  Ideia: "#9a96a1",
  Roteiro: "#7c4ddb",
  Produção: "#d99a06",
  Aprovação: "#2f6ef0",
  Agendado: "#0f9b86",
  Postado: "#16a25b",
};

export const DONE: StatusPeca[] = ["Agendado", "Postado"];

export const FUNC: [ Exclude<FuncaoFunil, "">, string, string ][] = [
  ["Atrair", "#3b82f6", "alcançar gente nova"],
  ["Qualificar", "#7c7a85", "mostrar autoridade e explicar"],
  ["Conectar", "#e11d48", "gerar identificação e confiança"],
  ["Vender", "#ea8a0c", "oferta e chamada para ação"],
  ["Comunidade", "#10b981", "interação e senso de grupo"],
];

export const FC: Record<string, string> = Object.fromEntries(FUNC.map((x) => [x[0], x[1]]));

export const TAGS: [string, string][] = [
  ["lgbt", "LGBTQIAPN+"],
  ["trans", "Trans"],
  ["futebol", "Futebol e esporte"],
  ["raca", "Raça e direitos humanos"],
  ["bahia", "Bahia e Salvador"],
];

export const DATAS: [string, string, string[]][] = [
  ["01-29", "Dia Nacional da Visibilidade Trans", ["trans", "lgbt"]],
  ["03-08", "Dia Internacional da Mulher", ["raca"]],
  ["03-21", "Dia Internacional contra a Discriminação Racial", ["raca"]],
  ["03-31", "Dia Internacional da Visibilidade Trans", ["trans", "lgbt"]],
  ["04-06", "Dia Internacional do Esporte para o Desenvolvimento e a Paz", ["futebol"]],
  ["05-17", "Dia Internacional contra a LGBTfobia", ["lgbt", "trans"]],
  ["05-25", "Dia Mundial do Futebol", ["futebol"]],
  ["06-28", "Dia do Orgulho LGBTQIAPN+", ["lgbt", "trans"]],
  ["07-02", "Independência da Bahia", ["bahia"]],
  ["07-19", "Dia Nacional do Futebol", ["futebol"]],
  ["07-25", "Dia da Mulher Negra Latino-americana e Caribenha", ["raca"]],
  ["08-29", "Dia da Visibilidade Lésbica", ["lgbt"]],
  ["09-23", "Dia da Visibilidade Bissexual", ["lgbt"]],
  ["10-26", "Dia da Visibilidade Intersexo", ["lgbt"]],
  ["11-20", "Dia da Consciência Negra", ["raca", "bahia"]],
  ["11-20", "Dia Internacional da Memória Trans", ["trans", "lgbt"]],
  ["12-01", "Dia Mundial de Luta contra a Aids", ["lgbt"]],
  ["12-10", "Dia Internacional dos Direitos Humanos", ["raca", "lgbt"]],
];

export const ORIG: Record<string, string> = {
  claude: "Claude",
  ia: "Gemini IA",
  lohan: "Você",
};

export const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const CATS: CategoriaFrente[] = ["Pessoal", "Projetos", "Comercial"];
