"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Frente,
  Peca,
  Ideia,
  TemaPeriodo,
  AnexoPeca,
  TipoPeca,
  StatusPeca,
  FuncaoFunil,
  CategoriaFrente,
  TIPOS,
  STATUS,
  SCOL,
  DONE,
  FUNC,
  FC,
  TAGS,
  DATAS,
  ORIG,
  MESES,
  DIAS,
  CATS,
} from "@/lib/types";
import { INITIAL_DATA } from "@/lib/initialData";
import StoryFields from "@/app/components/StoryFields";
import ListaDoDia from "@/app/components/ListaDoDia";
import { montarCompartilhamento, novoCodigo } from "@/lib/stories";
import { getFirebaseServices, isFirebaseEnvConfigured } from "@/lib/firebase";
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  User,
} from "firebase/auth";
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
} from "firebase/firestore";

type ViewType =
  | "semana"
  | "mes"
  | "pipeline"
  | "ideias"
  | "temas"
  | "frentes"
  | "metricas"
  | "frente"
  | "peca"
  | "hoje";

type StudioTab = "roteiro" | "arte" | "legenda" | "resultados" | "tudo";

const pad = (n: number) => String(n).padStart(2, "0");
const DIAS_EXTENSO = [
  "domingo",
  "segunda",
  "terça",
  "quarta",
  "quinta",
  "sexta",
  "sábado",
];
const MESES_CURTOS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];
const fmt = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [a, b, c] = String(s).split("-").map(Number);
  return new Date(a || 2026, (b || 1) - 1, c || 1);
};
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const uid = (p: string) =>
  p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const catOf = (f: Frente): CategoriaFrente =>
  CATS.includes(f.categoria) ? f.categoria : "Projetos";

const ini = (f: { nome?: string }) => {
  const w = String(f.nome || "?")
    .split(/\s+/)
    .filter((x) => x.length > 3 || (/^[A-ZÁ-Ú]/.test(x) && x.length > 2));
  return (
    w.length > 1 ? w[0][0] + w[1][0] : String(f.nome || "?").slice(0, 2)
  ).toUpperCase();
};

const isStory = (p: Peca) => p.tipo === "Story";

async function compressImageFile(file: File, maxWidth = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(ev.target?.result || ""));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = reject;
      img.src = String(ev.target?.result || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function CentralDeConteudoPage() {
  const [todayS] = useState(() => fmt(new Date()));

  // Dados principais
  const [frentes, setFrentes] = useState<Frente[]>(INITIAL_DATA.frentes);
  const [pecas, setPecas] = useState<Peca[]>(INITIAL_DATA.pecas);
  const [ideias, setIdeias] = useState<Ideia[]>(INITIAL_DATA.ideias);
  const [temas, setTemas] = useState<Record<string, TemaPeriodo>>(
    INITIAL_DATA.temas
  );

  // Navegação e filtros rápidos
  const [view, setView] = useState<ViewType>("semana");
  const [homeMode, setHomeMode] = useState<"semana" | "mes" | "pipeline">(
    "semana"
  );
  const [curFrenteId, setCurFrenteId] = useState<string | null>(null);
  const [curPecaId, setCurPecaId] = useState<string | null>(null);
  const [studioTab, setStudioTab] = useState<StudioTab>("roteiro");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [quickFrenteFilter, setQuickFrenteFilter] = useState<string>("all");
  const [temaInlineOpen, setTemaInlineOpen] = useState<boolean>(false);
  const [prevNav, setPrevNav] = useState<{
    view: ViewType;
    cur: string | null;
    cursor: string;
  } | null>(null);
  const [cursor, setCursor] = useState<string>(() => {
    const t = new Date();
    return fmt(t.getDay() === 0 ? addDays(t, 1) : t);
  });
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  // Sincronização, tema e autenticação
  const [syncMode, setSyncMode] = useState<"carregando" | "local" | "online">(
    "carregando"
  );
  const [statusMsg, setStatusMsg] = useState<string>("carregando…");
  const [theme, setTheme] = useState<"auto" | "light" | "dark">("auto");
  const [user, setUser] = useState<User | null>(null);
  const lastLocalSaveRef = useRef<number>(0);
  const [authUnlocked, setAuthUnlocked] = useState<boolean>(false);
  const [emailInput, setEmailInput] = useState<string>("");
  const [passwordInput, setPasswordInput] = useState<string>("");
  const [isRegistering, setIsRegistering] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>("");

  // Configurações de IA e Backup
  const [aiProvider, setAiProvider] = useState<"auto" | "gemini" | "claude">(
    "auto"
  );
  const [customGeminiKey, setCustomGeminiKey] = useState<string>("");
  const [customAnthropicKey, setCustomAnthropicKey] = useState<string>("");
  const [customGeminiModel, setCustomGeminiModel] =
    useState<string>("gemini-4-hydrogen");
  const [customAnthropicModel, setCustomAnthropicModel] =
    useState<string>("claude-sonnet-4-5");
  const [serverAiConfigured, setServerAiConfigured] = useState<boolean>(false);
  const [pasteJsonText, setPasteJsonText] = useState<string>("");
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Estado de geração IA e Toast
  const [genBusy, setGenBusy] = useState<Record<string, boolean>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHydratedRef = useRef<boolean>(false);

  // Copiloto IA na peça (Refinamento personalizado e Adaptação Cross-Frente)
  const [customRefineInput, setCustomRefineInput] = useState<
    Record<string, string>
  >({});
  const [repurposeOpen, setRepurposeOpen] = useState<boolean>(false);
  const [repurposeFrente, setRepurposeFrente] = useState<string>("");
  const [repurposeTipo, setRepurposeTipo] = useState<TipoPeca>("Post");

  // Comando Livre / Despejo de Rotina (Organizador IA igual ao chat do Claude)
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);
  const [cmdInput, setCmdInput] = useState<string>("");
  const [cmdRecording, setCmdRecording] = useState<boolean>(false);
  const [cmdHistory, setCmdHistory] = useState<
    {
      role: "user" | "ai";
      text: string;
      badges?: string[];
    }[]
  >([]);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    frentes: Frente[];
    pecas: Peca[];
    ideias: Ideia[];
    temas: Record<string, TemaPeriodo>;
  } | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Drag & Drop (Calendário e Pipeline)
  const [draggedPecaId, setDraggedPecaId] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<StatusPeca | null>(null);

  // Modais e Lightbox
  const [modalState, setModalState] = useState<{
    peca: Peca;
    isNew: boolean;
    ideiaToApprove?: Ideia;
  } | null>(null);
  const [lightboxAnexo, setLightboxAnexo] = useState<AnexoPeca | null>(null);
  const [armedDeletePeca, setArmedDeletePeca] = useState<boolean>(false);
  const [armedDeleteFrente, setArmedDeleteFrente] = useState<string | null>(
    null
  );
  const [editFrenteId, setEditFrenteId] = useState<string | null>(null);
  const [novoLinkUrl, setNovoLinkUrl] = useState<string>("");
  const [novoLinkNome, setNovoLinkNome] = useState<string>("");

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    try {
      const savedHidden = localStorage.getItem("cc-hidden");
      if (savedHidden) setHidden(new Set(JSON.parse(savedHidden)));

      const savedTheme = localStorage.getItem("cc-theme") as
        | "auto"
        | "light"
        | "dark"
        | null;
      if (savedTheme) {
        setTheme(savedTheme);
        if (savedTheme === "auto") {
          document.documentElement.removeAttribute("data-theme");
        } else {
          document.documentElement.setAttribute("data-theme", savedTheme);
        }
      }

      const savedKey = localStorage.getItem("cc-gemini-key") || "";
      setCustomGeminiKey(savedKey);
      const savedClaudeKey = localStorage.getItem("cc-anthropic-key") || "";
      setCustomAnthropicKey(savedClaudeKey);
      const savedGemModel =
        localStorage.getItem("cc-gemini-model") || "gemini-4-hydrogen";
      setCustomGeminiModel(savedGemModel);
      const savedClaudeModel =
        localStorage.getItem("cc-anthropic-model") || "claude-sonnet-4-5";
      setCustomAnthropicModel(savedClaudeModel);
      const savedProv = localStorage.getItem("cc-ai-provider") as
        | "auto"
        | "gemini"
        | "claude"
        | null;
      if (savedProv) setAiProvider(savedProv);

      fetch("/api/ai/status")
        .then((r) => r.json())
        .then((st) => {
          if (st && st.serverConfigured) setServerAiConfigured(true);
        })
        .catch(() => {});

      const sessionOk = sessionStorage.getItem("cc-unlocked") === "1";
      if (!isFirebaseEnvConfigured || sessionOk) {
        setAuthUnlocked(true);
      }

      const savedLocalRaw = localStorage.getItem("cc-local");
      let localParsed: {
        frentes?: Frente[];
        pecas?: Peca[];
        ideias?: Ideia[];
        temas?: Record<string, TemaPeriodo>;
        atualizadoEm?: string;
      } | null = null;

      if (savedLocalRaw) {
        try {
          localParsed = JSON.parse(savedLocalRaw);
          if (Array.isArray(localParsed?.frentes) && localParsed.frentes.length > 0) {
            setFrentes(localParsed.frentes);
          }
          if (Array.isArray(localParsed?.pecas)) setPecas(localParsed.pecas);
          if (Array.isArray(localParsed?.ideias)) setIdeias(localParsed.ideias);
          if (localParsed?.temas && typeof localParsed.temas === "object") {
            setTemas(localParsed.temas);
          }
        } catch {}
      }

      // Carrega banco local em disco (data/central-db.json) quando no PC, comparando qual é mais recente
      fetch("/api/local-db")
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (res && res.exists && res.data) {
            const d = res.data;
            const diskTime = d.atualizadoEm ? Date.parse(d.atualizadoEm) : 0;
            const localTime = localParsed?.atualizadoEm
              ? Date.parse(localParsed.atualizadoEm)
              : 0;

            // Usa o disco se ele tiver timestamp igual/maior ou se o localStorage estiver vazio
            if (!localParsed || diskTime >= localTime) {
              if (Array.isArray(d.frentes) && d.frentes.length > 0) {
                setFrentes(d.frentes);
              }
              if (Array.isArray(d.pecas)) setPecas(d.pecas);
              if (Array.isArray(d.ideias)) setIdeias(d.ideias);
              if (d.temas && typeof d.temas === "object") {
                setTemas(d.temas);
              }
            }
            setStatusMsg("salvo no PC (data/central-db.json)");
          }
          isHydratedRef.current = true;
        })
        .catch(() => {
          isHydratedRef.current = true;
        });
    } catch (e) {
      console.error("Erro ao ler localStorage:", e);
    }

    const s = (window.location.hash || "").slice(1);
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^peca-([a-z0-9]+)-(\d{4}-\d{2}-\d{2})$/i))) {
      setView("peca");
      setCurPecaId(m[1]);
      setCursor(m[2]);
    } else if ((m = s.match(/^frente-([a-z0-9]+)-(\d{4}-\d{2}-\d{2})$/i))) {
      setView("frente");
      setCurFrenteId(m[1]);
      setCursor(m[2]);
    } else if (
      (m = s.match(
        /^(semana|mes|pipeline|ideias|temas|frentes|metricas|hoje)(?:-(\d{4}-\d{2}-\d{2}))?$/
      ))
    ) {
      const v = m[1] as ViewType;
      setView(v);
      if (v === "mes" || v === "pipeline") setHomeMode(v);
      if (m[2]) setCursor(m[2]);
    }
  }, []);

  useEffect(() => {
    const h =
      "#" +
      (view === "frente"
        ? `frente-${curFrenteId}`
        : view === "peca"
        ? `peca-${curPecaId}`
        : view) +
      "-" +
      cursor;
    if (window.location.hash !== h) {
      window.history.replaceState(null, "", h);
    }
  }, [view, curFrenteId, curPecaId, cursor]);

  const cloudHasDataRef = useRef({
    frentes: false,
    pecas: false,
    ideias: false,
    temas: false,
  });

  useEffect(() => {
    const { auth, db } = getFirebaseServices();
    if (!auth || !db) {
      setSyncMode("local");
      setStatusMsg("salvo no PC (data/central-db.json)");
      return;
    }

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (!u) {
        setSyncMode("local");
        setStatusMsg("modo local (PC)");
        return;
      }

      setAuthUnlocked(true);
      setSyncMode("online");
      setStatusMsg("sincronizando nuvem…");

      const unsubFrentes = onSnapshot(
        collection(db, "users", u.uid, "frentes"),
        (snap) => {
          const docs = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Frente, "id">),
          }));
          if (docs.length > 0) {
            cloudHasDataRef.current.frentes = true;
            setFrentes(docs);
          }
          setStatusMsg("sincronizado na nuvem");
        }
      );

      const unsubPecas = onSnapshot(
        collection(db, "users", u.uid, "pecas"),
        (snap) => {
          const docs = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Peca, "id">),
          }));
          if (docs.length > 0) {
            cloudHasDataRef.current.pecas = true;
            setPecas(docs);
          }
        }
      );

      const unsubIdeias = onSnapshot(
        collection(db, "users", u.uid, "ideias"),
        (snap) => {
          const docs = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Ideia, "id">),
          }));
          if (docs.length > 0) {
            cloudHasDataRef.current.ideias = true;
            setIdeias(docs);
          }
        }
      );

      const unsubTemas = onSnapshot(
        collection(db, "users", u.uid, "temas"),
        (snap) => {
          const map: Record<string, TemaPeriodo> = {};
          snap.docs.forEach((d) => {
            map[d.id] = {
              id: d.id,
              ...(d.data() as Omit<TemaPeriodo, "id">),
            };
          });
          if (Object.keys(map).length > 0) {
            cloudHasDataRef.current.temas = true;
            setTemas(map);
          }
        }
      );

      return () => {
        unsubFrentes();
        unsubPecas();
        unsubIdeias();
        unsubTemas();
      };
    });

    return () => unsubAuth();
  }, []);

  const persistSnapshotNow = (
    nextFrentes: Frente[],
    nextPecas: Peca[],
    nextIdeias: Ideia[],
    nextTemas: Record<string, TemaPeriodo>
  ) => {
    const payload = {
      frentes: nextFrentes,
      pecas: nextPecas,
      ideias: nextIdeias,
      temas: nextTemas,
      atualizadoEm: new Date().toISOString(),
    };
    lastLocalSaveRef.current = Date.parse(payload.atualizadoEm);
    try {
      localStorage.setItem("cc-local", JSON.stringify(payload));
    } catch (e) {
      console.error("Erro ao salvar no localStorage:", e);
    }

    fetch("/api/local-db", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    })
      .then((r) => {
        if (r.ok && syncMode === "local") {
          setStatusMsg("salvo no PC (data/central-db.json)");
        }
      })
      .catch(() => {});
  };

  // Modo local: ao voltar para a aba, recarrega o disco se algo (ex.: n8n) gravou depois
  // do último salvamento desta tela — evita que a tela aberta apague o que a automação criou.
  useEffect(() => {
    if (syncMode !== "local") return;
    const verificar = () => {
      if (document.visibilityState !== "visible" || !isHydratedRef.current) return;
      fetch("/api/local-db")
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          const d = res?.data;
          const t = d?.atualizadoEm ? Date.parse(d.atualizadoEm) : 0;
          if (!d || t <= lastLocalSaveRef.current) return;
          lastLocalSaveRef.current = t;
          if (Array.isArray(d.frentes) && d.frentes.length) setFrentes(d.frentes);
          if (Array.isArray(d.pecas)) setPecas(d.pecas);
          if (Array.isArray(d.ideias)) setIdeias(d.ideias);
          if (d.temas && typeof d.temas === "object") setTemas(d.temas);
          setStatusMsg("atualizado com o que a automação gravou");
        })
        .catch(() => {});
    };
    window.addEventListener("focus", verificar);
    document.addEventListener("visibilitychange", verificar);
    const t = setInterval(verificar, 60000);
    return () => {
      window.removeEventListener("focus", verificar);
      document.removeEventListener("visibilitychange", verificar);
      clearInterval(t);
    };
  }, [syncMode]);

  // Salva sempre no LocalStorage e no arquivo em disco (após hidratação inicial concluída)
  useEffect(() => {
    if (syncMode === "carregando" || !isHydratedRef.current) return;
    persistSnapshotNow(frentes, pecas, ideias, temas);
  }, [frentes, pecas, ideias, temas, syncMode]);

  const putCloud = async (
    colName: "frentes" | "pecas" | "ideias" | "temas",
    obj: { id: string; [k: string]: unknown }
  ) => {
    const { db } = getFirebaseServices();
    if (!db || !user) return;
    try {
      setStatusMsg("salvando na nuvem…");
      // Se esta coleção ainda estava vazia na nuvem, semeia os demais itens locais junto
      // para o onSnapshot não apagar o restante da lista da tela ao receber o 1º documento.
      if (!cloudHasDataRef.current[colName]) {
        cloudHasDataRef.current[colName] = true;
        const existingItems: { id: string; [k: string]: unknown }[] =
          colName === "frentes"
            ? frentes.map((x) => ({ ...x }))
            : colName === "pecas"
            ? pecas.map((x) => ({ ...x }))
            : colName === "ideias"
            ? ideias.map((x) => ({ ...x }))
            : Object.entries(temas).map(([k, x]) => ({ ...x, id: k }));
        await Promise.all(
          existingItems
            .filter((item) => item.id !== obj.id)
            .map((item) => {
              const { id: itemId, ...itemRest } = item;
              return setDoc(doc(db, "users", user.uid, colName, itemId), itemRest, {
                merge: true,
              });
            })
        );
      }
      const { id, ...rest } = obj;
      await setDoc(doc(db, "users", user.uid, colName, id), rest, {
        merge: true,
      });
      setStatusMsg("tudo salvo na nuvem");
    } catch (err) {
      console.error(`Erro ao salvar ${colName}/${obj.id} no Firestore:`, err);
      setStatusMsg("salvo no PC");
    }
  };

  const delCloud = async (
    colName: "frentes" | "pecas" | "ideias" | "temas",
    id: string
  ) => {
    const { db } = getFirebaseServices();
    if (!db || !user) return;
    try {
      await deleteDoc(doc(db, "users", user.uid, colName, id));
      setStatusMsg("tudo salvo na nuvem");
    } catch {}
  };

  // ---------- Player do time: publica os stories das frentes compartilhadas ----------
  const shareCacheRef = useRef<Record<string, string>>({});
  const [shareFrenteId, setShareFrenteId] = useState<string>("netgool");
  useEffect(() => {
    if (syncMode !== "online" || !user) return;
    const { db } = getFirebaseServices();
    if (!db) return;
    const t = setTimeout(() => {
      frentes
        .filter((f) => f.compartilhamento)
        .forEach((f) => {
          const codigo = f.compartilhamento as string;
          const dados = montarCompartilhamento(user.uid, f, pecas);
          const chave = JSON.stringify({ ...dados, atualizadoEm: "" });
          if (shareCacheRef.current[codigo] === chave) return;
          shareCacheRef.current[codigo] = chave;
          setDoc(doc(db, "compartilhados", codigo), dados).catch(() => {
            delete shareCacheRef.current[codigo];
          });
        });
    }, 2000);
    return () => clearTimeout(t);
  }, [pecas, frentes, syncMode, user]);

  const linkDoTime = (f: Frente) => {
    const base = typeof window !== "undefined" ? window.location.origin : "";
    return syncMode === "online" && f.compartilhamento
      ? `${base}/time?k=${f.compartilhamento}`
      : `${base}/time?f=${f.id}`;
  };

  const desativarLinkDoTime = async (f: Frente) => {
    const codigo = f.compartilhamento;
    saveFrente({ ...f, compartilhamento: "" });
    const { db } = getFirebaseServices();
    if (db && user && codigo) {
      try {
        await deleteDoc(doc(db, "compartilhados", codigo));
      } catch {}
    }
    showToast("Link do time desativado.");
  };

  const pushAllLocalToCloud = async () => {
    const { db } = getFirebaseServices();
    if (!db || !user) {
      showToast("Faça login na nuvem primeiro para enviar seus dados.");
      return;
    }
    setStatusMsg("enviando dados para a nuvem…");
    try {
      await Promise.all([
        ...frentes.map((f) => putCloud("frentes", { ...f })),
        ...pecas.map((p) => putCloud("pecas", { ...p })),
        ...ideias.map((i) => putCloud("ideias", { ...i })),
        ...Object.entries(temas).map(([k, t]) =>
          putCloud("temas", { ...t, id: k })
        ),
      ]);
      showToast("Todos os dados foram sincronizados com a nuvem!");
    } catch {
      showToast("Erro ao sincronizar alguns itens.");
    }
  };

  const savePeca = (p: Peca) => {
    setPecas((prev) => {
      const idx = prev.findIndex((x) => x.id === p.id);
      const next =
        idx > -1
          ? prev.map((x, i) => (i === idx ? p : x))
          : [...prev, p];
      persistSnapshotNow(frentes, next, ideias, temas);
      return next;
    });
    putCloud("pecas", { ...p });
  };

  const saveFrente = (f: Frente) => {
    setFrentes((prev) => {
      const idx = prev.findIndex((x) => x.id === f.id);
      const next =
        idx > -1
          ? prev.map((x, i) => (i === idx ? f : x))
          : [...prev, f];
      persistSnapshotNow(next, pecas, ideias, temas);
      return next;
    });
    putCloud("frentes", { ...f });
  };

  const saveIdeia = (i: Ideia) => {
    setIdeias((prev) => {
      const idx = prev.findIndex((x) => x.id === i.id);
      const next =
        idx > -1
          ? prev.map((x, k) => (k === idx ? i : x))
          : [...prev, i];
      persistSnapshotNow(frentes, pecas, next, temas);
      return next;
    });
    putCloud("ideias", { ...i });
  };

  const cycleStatusPeca = (e: React.MouseEvent, p: Peca) => {
    e.stopPropagation();
    const idx = STATUS.indexOf(p.status);
    const nextStatus = STATUS[(idx + 1) % STATUS.length];
    savePeca({ ...p, status: nextStatus });
    showToast(`Status de "${p.titulo.slice(0, 28)}…": ${nextStatus}`);
  };

  const fr = (id: string): Frente =>
    frentes.find((f) => f.id === id) || {
      id: "?",
      nome: "Frente removida",
      categoria: "Projetos",
      perfil: "",
      segmento: "",
      tom: "",
      cor: "#888888",
      metaPosts: 0,
      metaStories: 0,
      metaStoriesDia: 0,
      ritmoTema: "mes",
      ordem: 99,
    };

  const isLate = (p: Peca) => p.data < todayS && !DONE.includes(p.status);

  const orderedFrentes = useMemo(
    () =>
      CATS.flatMap((c) =>
        frentes
          .filter((f) => catOf(f) === c)
          .sort((a, b) => (a.ordem ?? 99) - (b.ordem ?? 99))
      ),
    [frentes]
  );

  const byCat = (c: CategoriaFrente) =>
    orderedFrentes.filter((f) => catOf(f) === c);

  const novasIdeias = useMemo(
    () => ideias.filter((i) => i.status === "nova"),
    [ideias]
  );

  const visible = (p: Peca) => {
    if (hidden.has(p.frente)) return false;
    if (quickFrenteFilter !== "all" && p.frente !== quickFrenteFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.titulo.toLowerCase().includes(q) ||
        (p.notas || "").toLowerCase().includes(q) ||
        fr(p.frente).nome.toLowerCase().includes(q)
      );
    }
    return true;
  };

  const monthKey = (c = cursor) => c.slice(0, 7);
  const weekDays = (c = cursor) => {
    const m = monday(parse(c));
    return [...Array(7)].map((_, i) => fmt(addDays(m, i)));
  };

  const periodOf = (f: Frente, c = cursor) =>
    f.ritmoTema === "semana" ? "w" + fmt(monday(parse(c))) : "m" + c.slice(0, 7);

  const temaOf = (f: Frente, c = cursor): TemaPeriodo =>
    temas[f.id + "__" + periodOf(f, c)] || {
      frente: f.id,
      periodo: periodOf(f, c),
      tema: "",
      pautas: "",
    };

  const periodName = (f: Frente, c = cursor) => {
    if (f.ritmoTema === "semana") {
      const m = monday(parse(c));
      const e = addDays(m, 6);
      return (
        "semana de " +
        m.getDate() +
        (m.getMonth() !== e.getMonth() ? "/" + (m.getMonth() + 1) : "") +
        " a " +
        e.getDate() +
        "/" +
        (e.getMonth() + 1)
      );
    }
    return MESES[parse(c).getMonth()];
  };

  const saveTema = (f: Frente, field: "tema" | "pautas", val: string) => {
    const k = f.id + "__" + periodOf(f);
    const current = temas[k] || {
      frente: f.id,
      periodo: periodOf(f),
      tema: "",
      pautas: "",
    };
    const updated: TemaPeriodo = { ...current, [field]: val };
    setTemas((prev) => {
      const next = { ...prev, [k]: updated };
      persistSnapshotNow(frentes, pecas, ideias, next);
      return next;
    });
    putCloud("temas", { id: k, ...updated });
  };

  const proxDatas = (f: Frente, dias = 60, from = cursor) => {
    const tg = f.datas || [];
    if (!tg.length) return [];
    const a = parse(from < todayS ? todayS : from);
    const out: { data: string; nome: string }[] = [];
    for (let y = a.getFullYear(); y <= a.getFullYear() + 1; y++) {
      DATAS.forEach(([md, n, t]) => {
        if (!t.some((x) => tg.includes(x))) return;
        const d = parse(`${y}-${md}`);
        const diff = (d.getTime() - a.getTime()) / 864e5;
        if (diff >= 0 && diff <= dias) out.push({ data: fmt(d), nome: n });
      });
    }
    return out.sort((x, y) => (x.data < y.data ? -1 : 1));
  };

  const dayLabel = (s: string) => {
    const d = parse(s);
    return s === todayS
      ? "hoje"
      : DIAS[(d.getDay() + 6) % 7] + " " + pad(d.getDate());
  };

  const periodLabel = () => {
    const d = parse(cursor);
    if (view === "semana" || view === "frente") {
      const m = monday(d);
      const e = addDays(m, 6);
      return (
        m.getDate() +
        (m.getMonth() !== e.getMonth() ? " de " + MESES[m.getMonth()] : "") +
        " a " +
        e.getDate() +
        " de " +
        MESES[e.getMonth()]
      );
    }
    const t = MESES[d.getMonth()];
    return t[0].toUpperCase() + t.slice(1) + " " + d.getFullYear();
  };

  const periodLabelWeek = () => {
    const m = monday(parse(cursor));
    const e = addDays(m, 6);
    return (
      m.getDate() +
      (m.getMonth() !== e.getMonth() ? " de " + MESES[m.getMonth()] : "") +
      " a " +
      e.getDate() +
      " de " +
      MESES[e.getMonth()]
    );
  };

  const nextFreeDay = (fid: string) => {
    const days = weekDays();
    for (const d of days) {
      if (
        d >= todayS &&
        !pecas.some((p) => p.frente === fid && p.data === d && !isStory(p))
      ) {
        return d;
      }
    }
    return days[0] >= todayS ? days[0] : todayS;
  };

  const toggleHidden = (id: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem("cc-hidden", JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  const toggleCatHidden = (cat: CategoriaFrente) => {
    const ids = byCat(cat).map((f) => f.id);
    setHidden((prev) => {
      const next = new Set(prev);
      const allHidden = ids.every((i) => next.has(i));
      ids.forEach((i) => (allHidden ? next.delete(i) : next.add(i)));
      try {
        localStorage.setItem("cc-hidden", JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  // Atalho Ctrl/Cmd + K abre o "Pedir à IA"
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const cycleTheme = () => {
    const next =
      theme === "auto" ? "dark" : theme === "dark" ? "light" : "auto";
    setTheme(next);
    localStorage.setItem("cc-theme", next);
    if (next === "auto") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", next);
    }
    showToast(
      `Tema: ${
        next === "auto" ? "Automático" : next === "dark" ? "Escuro" : "Claro"
      }`
    );
  };

  const isAiConnected =
    serverAiConfigured ||
    Boolean(customGeminiKey.trim()) ||
    Boolean(customAnthropicKey.trim());

  // ---------- Geração com Gemini / Claude IA ----------
  const gerarIdeiasIA = async (f: Frente) => {
    if (!isAiConnected) {
      showToast(
        "A IA não está ligada. Clique nas Configurações (engrenagem no menu) para adicionar sua chave do Gemini ou Claude."
      );
      setSettingsOpen(true);
      return;
    }
    const key = "ideias-" + f.id;
    if (genBusy[key]) return;
    setGenBusy((prev) => ({ ...prev, [key]: true }));

    const t = temaOf(f);
    const recentes = pecas
      .filter((p) => p.frente === f.id)
      .slice(-12)
      .map((p) => p.titulo);
    const abertas = ideias
      .filter((i) => i.frente === f.id && i.status === "nova")
      .map((i) => i.titulo);
    const descartadas = ideias
      .filter((i) => i.frente === f.id && i.status === "descartada")
      .slice(-20)
      .map((i) => i.titulo);
    const quantidade = Math.max(3, Math.min(6, (+f.metaPosts || 2) + 2));

    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/ideas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          frente: f,
          temaAtual: t.tema,
          pautasAtuais: t.pautas,
          periodoNome: periodName(f),
          datasProximas: proxDatas(f),
          recentes,
          abertas,
          descartadas,
          quantidade,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro na requisição de IA");
      }

      const list = Array.isArray(data.ideias) ? data.ideias : [];
      const now = new Date().toISOString();
      const usedOrigin = data.provider === "claude" ? "claude" : "ia";
      list.forEach((x: Record<string, string>) => {
        if (!x || !x.titulo) return;
        const nova: Ideia = {
          id: uid("i"),
          frente: f.id,
          titulo: String(x.titulo).slice(0, 140),
          descricao: String(x.descricao || ""),
          ...(x.data && /^\d{4}-\d{2}-\d{2}$/.test(x.data)
            ? { data: x.data }
            : {}),
          tipo: TIPOS.includes(x.tipo as TipoPeca)
            ? (x.tipo as TipoPeca)
            : "Post",
          funcao: FC[x.funcao] ? (x.funcao as FuncaoFunil) : "",
          origem: usedOrigin,
          status: "nova",
          criadoEm: now,
        };
        saveIdeia(nova);
      });

      showToast(
        `${list.length} ideias novas na caixa de ${f.nome}${
          data.mode === "LIVE_CLAUDE"
            ? " (via Claude)"
            : data.mode === "LIVE_GEMINI"
            ? " (via Gemini IA)"
            : ""
        }`
      );
    } catch (e: unknown) {
      showToast(
        e instanceof Error
          ? e.message
          : "Não consegui gerar ideias agora. Tente de novo."
      );
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  // 1. Copiloto: Gerar Pacote Completo da Peça (Roteiro + Arte + Legenda de uma vez)
  const gerarPacoteCompletoIA = async (p: Peca) => {
    if (!isAiConnected) {
      showToast("Conecte sua chave de IA nas Configurações (engrenagem no menu) primeiro.");
      setSettingsOpen(true);
      return;
    }
    const key = p.id + "-fullpack";
    if (genBusy[key]) return;
    setGenBusy((prev) => ({ ...prev, [key]: true }));

    const f = fr(p.frente);
    const t = temaOf(f);
    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          action: "full_pack",
          frente: f,
          peca: p,
          temaAtual: t.tema,
          pautasAtuais: t.pautas,
          periodoNome: periodName(f),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao gerar pacote");

      const updated: Peca = {
        ...p,
        roteiro: data.roteiro || p.roteiro,
        promptArte: p.tipo === "Artigo" ? p.promptArte : data.promptArte || p.promptArte,
        legenda: data.legenda || p.legenda,
        status: p.status === "Ideia" ? "Roteiro" : p.status,
      };
      savePeca(updated);
      setStudioTab("tudo");
      showToast("Pacote completo (Roteiro + Arte + Legenda) gerado!");
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Erro ao gerar pacote completo.");
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  // 2. Copiloto: Refinar / Ajustar texto existente com instrução rápida
  const refinarEntregaIA = async (
    p: Peca,
    campo: "roteiro" | "promptArte" | "legenda",
    instrucao: string
  ) => {
    if (!instrucao.trim()) return;
    if (!isAiConnected) {
      showToast("Conecte sua chave de IA nas Configurações (engrenagem no menu) primeiro.");
      setSettingsOpen(true);
      return;
    }
    const key = p.id + "-refine-" + campo;
    if (genBusy[key]) return;
    setGenBusy((prev) => ({ ...prev, [key]: true }));

    const f = fr(p.frente);
    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          action: "refine",
          frente: f,
          peca: p,
          campo,
          textoAtual: p[campo] || "",
          instrucao,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao refinar texto");

      savePeca({ ...p, [campo]: data.text });
      setCustomRefineInput((prev) => ({ ...prev, [campo]: "" }));
      showToast(`Ajuste aplicado em ${campo}!`);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Erro ao ajustar com IA.");
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  // 3. Copiloto: Adaptar / Multiplicar peça para outra Frente e Formato
  const adaptarPecaOutraFrenteIA = async (p: Peca) => {
    if (!isAiConnected) {
      showToast("Conecte sua chave de IA nas Configurações (engrenagem no menu) primeiro.");
      setSettingsOpen(true);
      return;
    }
    const targetFid = repurposeFrente || orderedFrentes.find((x) => x.id !== p.frente)?.id || p.frente;
    const fOrigem = fr(p.frente);
    const fDestino = fr(targetFid);
    const key = p.id + "-repurpose";
    if (genBusy[key]) return;
    setGenBusy((prev) => ({ ...prev, [key]: true }));

    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          action: "repurpose",
          pecaOrigem: p,
          frenteOrigem: fOrigem,
          frenteDestino: fDestino,
          formatoDestino: repurposeTipo,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao adaptar peça");

      const novaPeca: Peca = {
        id: uid("p"),
        frente: fDestino.id,
        tipo: repurposeTipo,
        titulo: String(data.titulo || `${p.titulo} (${fDestino.nome})`),
        data: p.data,
        status: "Roteiro",
        funcao: FC[data.funcao] ? (data.funcao as FuncaoFunil) : p.funcao,
        notas: String(data.notas || `Adaptado de ${fOrigem.nome}`),
        roteiro: String(data.roteiro || ""),
        legenda: String(data.legenda || ""),
        anexos: [],
      };
      savePeca(novaPeca);
      setRepurposeOpen(false);
      setCurPecaId(novaPeca.id);
      showToast(`Peça adaptada e criada para ${fDestino.nome}!`);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Erro ao adaptar peça.");
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  // 4. Copiloto: Sugerir Tema e Pautas da Semana/Mês com IA
  const sugerirTemaIA = async (f: Frente) => {
    if (!isAiConnected) {
      showToast("Conecte sua chave de IA nas Configurações (engrenagem no menu) primeiro.");
      setSettingsOpen(true);
      return;
    }
    const key = "tema-ia-" + f.id;
    if (genBusy[key]) return;
    setGenBusy((prev) => ({ ...prev, [key]: true }));

    const recentes = pecas
      .filter((p) => p.frente === f.id)
      .slice(-8)
      .map((p) => p.titulo);

    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          action: "suggest_theme",
          frente: f,
          periodoNome: periodName(f),
          datasProximas: proxDatas(f),
          recentes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao sugerir tema");

      const k = f.id + "__" + periodOf(f);
      const updated: TemaPeriodo = {
        frente: f.id,
        periodo: periodOf(f),
        tema: data.tema || "",
        pautas: data.pautas || "",
      };
      setTemas((prev) => {
        const next = { ...prev, [k]: updated };
        persistSnapshotNow(frentes, pecas, ideias, next);
        return next;
      });
      putCloud("temas", { id: k, ...updated });
      showToast(`Tema e pautas sugeridos para ${f.nome}!`);
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Erro ao sugerir tema.");
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const gerarEntregaIA = async (
    p: Peca,
    campo: "roteiro" | "promptArte" | "legenda"
  ) => {
    if (!isAiConnected) {
      showToast(
        "A IA não está ligada. Clique nas Configurações (engrenagem no menu) para adicionar sua chave do Gemini ou Claude."
      );
      setSettingsOpen(true);
      return;
    }
    const key = p.id + campo;
    if (genBusy[key]) return;
    setGenBusy((prev) => ({ ...prev, [key]: true }));

    const f = fr(p.frente);
    const t = temaOf(f);

    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/deliverable", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          frente: f,
          peca: p,
          campo,
          temaAtual: t.tema,
          pautasAtuais: t.pautas,
          periodoNome: periodName(f),
          datasProximas: proxDatas(f),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao gerar conteúdo");
      }

      const updated: Peca = { ...p, [campo]: data.text };
      savePeca(updated);
      showToast(
        `Pronto! ${
          campo === "roteiro"
            ? "Roteiro gerado"
            : campo === "promptArte"
            ? "Briefing e prompt gerados"
            : "Legenda gerada"
        }. Revise e ajuste.`
      );
    } catch (e: unknown) {
      showToast(
        e instanceof Error
          ? e.message
          : "Não consegui gerar agora. Tente de novo."
      );
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  // 5. Comando Livre / Despejo de Rotina (Cria peças, define temas e joga ideias na caixa sozinho)
  const toggleMicDictation = () => {
    if (cmdRecording && recognitionRef.current) {
      recognitionRef.current.stop();
      setCmdRecording(false);
      return;
    }
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast("Ditado por voz não suportado neste navegador. Use Chrome ou Edge.");
      return;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rec = new (SpeechRec as any)();
      rec.lang = "pt-BR";
      rec.continuous = true;
      rec.interimResults = false;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onresult = (ev: any) => {
        let transcript = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) {
            transcript += ev.results[i][0].transcript + " ";
          }
        }
        if (transcript.trim()) {
          setCmdInput((prev) => (prev ? prev + " " : "") + transcript.trim());
        }
      };
      rec.onerror = () => setCmdRecording(false);
      rec.onend = () => setCmdRecording(false);
      recognitionRef.current = rec;
      rec.start();
      setCmdRecording(true);
      showToast("Microfone ligado! Fale o que rolou na sua semana…");
    } catch {
      showToast("Não foi possível iniciar o microfone.");
    }
  };

  const executarComandoLivreIA = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const msg = cmdInput.trim();
    if (!msg) return;
    if (!isAiConnected) {
      showToast("Conecte sua chave do Gemini ou do Claude nas Configurações (engrenagem no menu) primeiro.");
      setSettingsOpen(true);
      return;
    }
    if (genBusy["cmd-ia"]) return;

    if (cmdRecording && recognitionRef.current) {
      recognitionRef.current.stop();
      setCmdRecording(false);
    }

    // Guarda foto anterior para permitir Desfazer em 1 clique
    setUndoSnapshot({
      frentes: [...frentes],
      pecas: [...pecas],
      ideias: [...ideias],
      temas: { ...temas },
    });

    setCmdInput("");
    const nextHist = [...cmdHistory, { role: "user" as const, text: msg }];
    setCmdHistory(nextHist);
    setGenBusy((prev) => ({ ...prev, "cmd-ia": true }));

    try {
      const idToken = user ? await user.getIdToken() : "";
      const temasAtuais = orderedFrentes.map((f) => ({
        ...temaOf(f),
        frente: f.id,
        periodo: periodOf(f),
      }));
      const datasProximas = orderedFrentes.flatMap((f) =>
        proxDatas(f, 45).map((d) => ({ ...d, frente: f.id }))
      );

      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ai-provider": aiProvider,
          "x-gemini-model": customGeminiModel,
          "x-anthropic-model": customAnthropicModel,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          ...(customGeminiKey ? { "x-gemini-api-key": customGeminiKey } : {}),
          ...(customAnthropicKey
            ? { "x-anthropic-api-key": customAnthropicKey }
            : {}),
        },
        body: JSON.stringify({
          action: "command",
          mensagem: msg,
          hoje: todayS,
          cursor,
          frentes: orderedFrentes,
          temasAtuais,
          pecasRecentes: pecas.slice(-30),
          ideiasAbertas: novasIdeias,
          datasProximas,
          historico: nextHist,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao processar comando");

      const badges: string[] = [];
      let nextPecas = [...pecas];
      let nextIdeias = [...ideias];
      const nextTemas = { ...temas };

      // 1. Aplica Temas Atualizados
      if (Array.isArray(data.temasAtualizados) && data.temasAtualizados.length > 0) {
        let countT = 0;
        data.temasAtualizados.forEach(
          (t: { frente: string; tema?: string; pautas?: string }) => {
            const fObj = frentes.find((x) => x.id === t.frente);
            if (!fObj) return;
            const k = fObj.id + "__" + periodOf(fObj);
            const curT = nextTemas[k] || {
              frente: fObj.id,
              periodo: periodOf(fObj),
              tema: "",
              pautas: "",
            };
            const upT: TemaPeriodo = {
              ...curT,
              tema: t.tema ?? curT.tema,
              pautas: t.pautas ?? curT.pautas,
            };
            nextTemas[k] = upT;
            putCloud("temas", { id: k, ...upT });
            countT++;
          }
        );
        if (countT > 0) badges.push(`${countT} tema(s) definido(s)`);
      }

      // 2. Aplica Peças Atualizadas
      if (Array.isArray(data.pecasAtualizadas) && data.pecasAtualizadas.length > 0) {
        let countUp = 0;
        data.pecasAtualizadas.forEach((up: Partial<Peca> & { id: string }) => {
          const idx = nextPecas.findIndex((x) => x.id === up.id);
          if (idx === -1) return;
          const merged: Peca = {
            ...nextPecas[idx],
            ...(up.titulo ? { titulo: up.titulo } : {}),
            ...(up.data && /^\d{4}-\d{2}-\d{2}$/.test(up.data)
              ? { data: up.data }
              : {}),
            ...(up.status && STATUS.includes(up.status as StatusPeca)
              ? { status: up.status as StatusPeca }
              : {}),
            ...(up.notas !== undefined ? { notas: up.notas } : {}),
            ...(up.roteiro ? { roteiro: up.roteiro } : {}),
          };
          nextPecas[idx] = merged;
          putCloud("pecas", { ...merged });
          countUp++;
        });
        if (countUp > 0) badges.push(`${countUp} peça(s) atualizada(s)`);
      }

      // 3. Aplica Novas Peças no Calendário
      if (Array.isArray(data.novasPecas) && data.novasPecas.length > 0) {
        let countP = 0;
        data.novasPecas.forEach((np: Record<string, string>) => {
          if (!np.titulo || !frentes.some((x) => x.id === np.frente)) return;
          const created: Peca = {
            id: uid("p"),
            frente: np.frente,
            tipo: TIPOS.includes(np.tipo as TipoPeca)
              ? (np.tipo as TipoPeca)
              : "Post",
            titulo: String(np.titulo).slice(0, 140),
            data:
              np.data && /^\d{4}-\d{2}-\d{2}$/.test(np.data)
                ? np.data
                : nextFreeDay(np.frente),
            status: STATUS.includes(np.status as StatusPeca)
              ? (np.status as StatusPeca)
              : np.roteiro
              ? "Roteiro"
              : "Ideia",
            funcao: FC[np.funcao] ? (np.funcao as FuncaoFunil) : "",
            notas: String(np.notas || ""),
            ...(np.roteiro ? { roteiro: String(np.roteiro) } : {}),
            ...(np.legenda ? { legenda: String(np.legenda) } : {}),
            anexos: [],
          };
          nextPecas = [...nextPecas, created];
          putCloud("pecas", { ...created });
          countP++;
        });
        if (countP > 0) badges.push(`+${countP} peça(s) no calendário`);
      }

      // 4. Aplica Novas Ideias na Caixa
      if (Array.isArray(data.novasIdeias) && data.novasIdeias.length > 0) {
        let countI = 0;
        const nowIso = new Date().toISOString();
        data.novasIdeias.forEach((ni: Record<string, string>) => {
          if (!ni.titulo || !frentes.some((x) => x.id === ni.frente)) return;
          const createdI: Ideia = {
            id: uid("i"),
            frente: ni.frente,
            titulo: String(ni.titulo).slice(0, 140),
            descricao: String(ni.descricao || ""),
            tipo: TIPOS.includes(ni.tipo as TipoPeca)
              ? (ni.tipo as TipoPeca)
              : "Post",
            funcao: FC[ni.funcao] ? (ni.funcao as FuncaoFunil) : "",
            ...(ni.data && /^\d{4}-\d{2}-\d{2}$/.test(ni.data)
              ? { data: ni.data }
              : {}),
            origem: aiProvider === "claude" ? "claude" : "ia",
            status: "nova",
            criadoEm: nowIso,
          };
          nextIdeias = [...nextIdeias, createdI];
          putCloud("ideias", { ...createdI });
          countI++;
        });
        if (countI > 0) badges.push(`+${countI} ideia(s) na caixa`);
      }

      setPecas(nextPecas);
      setIdeias(nextIdeias);
      setTemas(nextTemas);
      persistSnapshotNow(frentes, nextPecas, nextIdeias, nextTemas);

      setCmdHistory([
        ...nextHist,
        {
          role: "ai",
          text: data.resposta || "Pronto! Atualizei sua Central.",
          badges,
        },
      ]);
      if (badges.length > 0) {
        showToast(badges.join(" · "));
      }
    } catch (err: unknown) {
      setCmdHistory([
        ...nextHist,
        {
          role: "ai",
          text:
            err instanceof Error
              ? `Erro: ${err.message}`
              : "Não consegui processar o comando agora.",
        },
      ]);
    } finally {
      setGenBusy((prev) => {
        const copy = { ...prev };
        delete copy["cmd-ia"];
        return copy;
      });
    }
  };

  const desfazerUltimoComando = () => {
    if (!undoSnapshot) return;
    setFrentes(undoSnapshot.frentes);
    setPecas(undoSnapshot.pecas);
    setIdeias(undoSnapshot.ideias);
    setTemas(undoSnapshot.temas);
    persistSnapshotNow(
      undoSnapshot.frentes,
      undoSnapshot.pecas,
      undoSnapshot.ideias,
      undoSnapshot.temas
    );
    setUndoSnapshot(null);
    showToast("Última organização da IA desfeita!");
  };

  // ---------- Drag & Drop ----------
  const handleDragStartPeca = (e: React.DragEvent, pecaId: string) => {
    e.dataTransfer.setData("text/plain", pecaId);
    e.dataTransfer.effectAllowed = "move";
    setDraggedPecaId(pecaId);
  };

  const handleDragEndPeca = () => {
    setDraggedPecaId(null);
    setDragOverDate(null);
    setDragOverStatus(null);
  };

  const handleDropOnDate = (e: React.DragEvent, targetDate: string) => {
    e.preventDefault();
    e.stopPropagation();
    const pecaId = e.dataTransfer.getData("text/plain") || draggedPecaId;
    setDraggedPecaId(null);
    setDragOverDate(null);
    if (!pecaId) return;

    const found = pecas.find((p) => p.id === pecaId);
    if (!found || found.data === targetDate) return;

    savePeca({ ...found, data: targetDate });
    showToast(`"${found.titulo}" reagendada para ${dayLabel(targetDate)}.`);
  };

  const handleDropOnStatus = (e: React.DragEvent, targetStatus: StatusPeca) => {
    e.preventDefault();
    e.stopPropagation();
    const pecaId = e.dataTransfer.getData("text/plain") || draggedPecaId;
    setDraggedPecaId(null);
    setDragOverStatus(null);
    if (!pecaId) return;

    const found = pecas.find((p) => p.id === pecaId);
    if (!found || found.status === targetStatus) return;

    savePeca({ ...found, status: targetStatus });
    showToast(`"${found.titulo}" movida para ${targetStatus}.`);
  };

  // ---------- Upload de Arquivos / Imagens ----------
  const handleUploadFiles = async (files: FileList | null, targetPeca: Peca) => {
    if (!files || files.length === 0) return;
    const novosAnexos: AnexoPeca[] = [];

    for (const file of Array.from(files)) {
      const isImg = file.type.startsWith("image/");
      const isVid = file.type.startsWith("video/");
      try {
        let dataUrl = "";
        if (isImg) {
          dataUrl = await compressImageFile(file);
        } else {
          if (file.size > 8 * 1024 * 1024) {
            showToast(
              `O arquivo "${file.name}" excede 8MB. Para vídeos grandes, adicione o link abaixo.`
            );
            continue;
          }
          dataUrl = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || ""));
            r.onerror = reject;
            r.readAsDataURL(file);
          });
        }
        novosAnexos.push({
          id: uid("att"),
          nome: file.name,
          tipo: isImg ? "imagem" : isVid ? "video" : "documento",
          mimeType: file.type,
          url: dataUrl,
          tamanhoBytes: file.size,
          criadoEm: new Date().toISOString(),
        });
      } catch (err) {
        console.error("Erro ao processar arquivo:", err);
      }
    }

    if (novosAnexos.length > 0) {
      savePeca({
        ...targetPeca,
        anexos: [...(targetPeca.anexos || []), ...novosAnexos],
      });
      showToast(`${novosAnexos.length} arquivo(s) anexado(s) à peça.`);
    }
  };

  // ---------- Exportar e Importar Backup ----------
  const handleExportBackup = () => {
    const blob = new Blob(
      [JSON.stringify({ frentes, pecas, ideias, temas }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `central-de-conteudo-backup-${todayS}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup JSON exportado!");
  };

  const applyImportedPayload = async (rawContent: string) => {
    let jsonStr = rawContent.trim();
    const htmlMatch = jsonStr.match(
      /<script[^>]*id=["']demo["'][^>]*>([\s\S]*?)<\/script>/i
    );
    if (htmlMatch) {
      jsonStr = htmlMatch[1].trim();
    }

    const parsed = JSON.parse(jsonStr);

    // Mescla por ID para que importar um arquivo parcial (ex.: só peças da Netgool)
    // NUNCA apague peças, ideias, frentes ou temas de outras frentes (ex.: Google Students).
    const mergeById = <T extends { id: string }>(base: T[], incoming: T[]): T[] => {
      const map = new Map<string, T>();
      base.forEach((item) => map.set(item.id, item));
      incoming.forEach((item) => {
        if (item && item.id) map.set(item.id, item);
      });
      return Array.from(map.values());
    };

    const newFrentes: Frente[] = Array.isArray(parsed.frentes)
      ? mergeById(frentes, parsed.frentes)
      : frentes;
    const newPecas: Peca[] = Array.isArray(parsed.pecas)
      ? mergeById(pecas, parsed.pecas)
      : pecas;
    const newIdeias: Ideia[] = Array.isArray(parsed.ideias)
      ? mergeById(ideias, parsed.ideias)
      : ideias;

    const newTemas: Record<string, TemaPeriodo> = { ...temas };
    if (Array.isArray(parsed.temas)) {
      parsed.temas.forEach((t: TemaPeriodo & { id?: string }) => {
        const key = t.id || `${t.frente}__${t.periodo}`;
        newTemas[key] = { ...t, id: key };
      });
    } else if (parsed.temas && typeof parsed.temas === "object") {
      Object.entries(parsed.temas).forEach(([k, v]) => {
        newTemas[k] = v as TemaPeriodo;
      });
    }

    setFrentes(newFrentes);
    setPecas(newPecas);
    setIdeias(newIdeias);
    setTemas(newTemas);
    persistSnapshotNow(newFrentes, newPecas, newIdeias, newTemas);

    const { db } = getFirebaseServices();
    if (db && user) {
      await Promise.all([
        ...newFrentes.map((f) => putCloud("frentes", { ...f })),
        ...newPecas.map((p) => putCloud("pecas", { ...p })),
        ...newIdeias.map((i) => putCloud("ideias", { ...i })),
        ...Object.entries(newTemas).map(([k, t]) =>
          putCloud("temas", { ...t, id: k })
        ),
      ]);
      showToast(
        `Mesclado e sincronizado na nuvem: ${newFrentes.length} frentes, ${newPecas.length} peças e ${newIdeias.length} ideias!`
      );
    } else {
      showToast(
        `Mesclado com sucesso: ${newFrentes.length} frentes, ${newPecas.length} peças e ${newIdeias.length} ideias!`
      );
    }
    setPasteJsonText("");
    setSettingsOpen(false);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await applyImportedPayload(String(reader.result || "{}"));
      } catch {
        showToast("Arquivo inválido. Use um .json ou .html exportado da Central.");
      }
    };
    reader.readAsText(file);
  };

  // ---------- Autenticação Firebase ----------
  const handleGoogleLogin = async () => {
    setAuthError("");
    const { auth, googleProvider } = getFirebaseServices();
    if (!auth) {
      setAuthUnlocked(true);
      sessionStorage.setItem("cc-unlocked", "1");
      return;
    }
    try {
      const res = await signInWithPopup(auth, googleProvider);
      const allowed = process.env.NEXT_PUBLIC_ALLOWED_EMAIL;
      if (allowed && res.user.email !== allowed) {
        await signOut(auth);
        setAuthError("Este e-mail não tem permissão para acessar o painel.");
        return;
      }
      setAuthUnlocked(true);
      sessionStorage.setItem("cc-unlocked", "1");
      showToast(`Bem-vindo, ${res.user.displayName || res.user.email}!`);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : "Falha ao entrar com Google."
      );
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const { auth } = getFirebaseServices();
    if (!auth) return;
    try {
      if (isRegistering) {
        await createUserWithEmailAndPassword(auth, emailInput, passwordInput);
      } else {
        await signInWithEmailAndPassword(auth, emailInput, passwordInput);
      }
      setAuthUnlocked(true);
      sessionStorage.setItem("cc-unlocked", "1");
      showToast("Acesso liberado!");
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : "Erro na autenticação por e-mail."
      );
    }
  };

  if (!authUnlocked && isFirebaseEnvConfigured) {
    return (
      <div className="overlay" style={{ alignItems: "center" }}>
        <div className="modal" style={{ width: "min(420px, 100%)" }}>
          <div className="logo" style={{ padding: 0 }}>
            <span className="mark">C</span>
            <div>
              <b>Central de Conteúdo</b>
              <small>Lohan Akin · Login na Nuvem</small>
            </div>
          </div>
          <p className="seg" style={{ margin: 0 }}>
            Entre com sua conta para sincronizar com o Firebase ou continue no
            Modo Local no seu PC.
          </p>
          <button
            type="button"
            className="btn primary"
            style={{ justifyContent: "center" }}
            onClick={handleGoogleLogin}
          >
            Entrar com Google
          </button>
          <form
            onSubmit={handleEmailAuth}
            style={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div className="field">
              <label>E-mail</label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="voce@exemplo.com"
              />
            </div>
            <div className="field">
              <label>Senha</label>
              <input
                type="password"
                required
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            {authError ? (
              <div style={{ color: "var(--late)", fontSize: 12 }}>
                {authError}
              </div>
            ) : null}
            <button type="submit" className="btn" style={{ justifyContent: "center" }}>
              {isRegistering ? "Criar conta" : "Entrar com E-mail"}
            </button>
          </form>
          <button
            type="button"
            className="btn"
            style={{ justifyContent: "center" }}
            onClick={() => {
              setAuthUnlocked(true);
              sessionStorage.setItem("cc-unlocked", "1");
            }}
          >
            Usar no Modo Local (PC)
          </button>
        </div>
      </div>
    );
  }

  // ---------- Navegação de telas ----------
  const openEditPeca = (p: Peca) => {
    if (view !== "peca") {
      setPrevNav({ view, cur: curFrenteId, cursor });
    }
    setArmedDeletePeca(false);
    setStudioTab("roteiro");
    setView("peca");
    setCurPecaId(p.id);
    setCursor(p.data);
    window.scrollTo(0, 0);
  };

  const openFrentePage = (fid: string) => {
    setPrevNav(null);
    setArmedDeleteFrente(null);
    setTemaInlineOpen(false);
    setView("frente");
    setCurFrenteId(fid);
    window.scrollTo(0, 0);
  };

  const goBack = () => {
    if (prevNav) {
      setView(prevNav.view);
      setCurFrenteId(prevNav.cur);
      setCursor(prevNav.cursor);
    } else {
      setView(homeMode);
    }
    setPrevNav(null);
  };

  const navigatePeriod = (dir: number) => {
    if (dir === 0) {
      setCursor(todayS);
      return;
    }
    const d = parse(cursor);
    if (view === "mes") {
      setCursor(fmt(new Date(d.getFullYear(), d.getMonth() + dir, 1)));
    } else {
      setCursor(fmt(addDays(d, 7 * dir)));
    }
  };

  const openNewPecaModal = (
    dateStr: string,
    frenteId?: string,
    defaultStatus: StatusPeca = "Ideia"
  ) => {
    const fid =
      frenteId ||
      (quickFrenteFilter !== "all" ? quickFrenteFilter : undefined) ||
      (orderedFrentes.find((f) => !hidden.has(f.id)) || frentes[0] || {}).id;
    if (!fid) return;
    setModalState({
      peca: {
        id: uid("p"),
        frente: fid,
        tipo: "Post",
        titulo: "",
        data: dateStr,
        status: defaultStatus,
        notas: "",
        funcao: "",
        anexos: [],
      },
      isNew: true,
    });
  };

  const openApproveIdeaModal = (i: Ideia) => {
    setModalState({
      peca: {
        id: uid("p"),
        frente: i.frente,
        tipo: i.tipo || "Post",
        titulo: i.titulo,
        data: i.data && i.data >= todayS ? i.data : nextFreeDay(i.frente),
        status: "Roteiro",
        notas: i.descricao || "",
        funcao: i.funcao || "",
        origem: i.origem,
        ideia: i.id,
        anexos: [],
      },
      isNew: true,
      ideiaToApprove: i,
    });
  };

  // ---------- Componentes Visuais Reutilizáveis ----------
  const renderSubToolbar = () => (
    <div className="SubToolbar">
      <div className="filter-pills">
        <button
          className={`fpill${quickFrenteFilter === "all" ? " active" : ""}`}
          onClick={() => setQuickFrenteFilter("all")}
        >
          Todas as frentes
        </button>
        {orderedFrentes
          .filter((f) => !hidden.has(f.id))
          .map((f) => (
            <button
              key={f.id}
              className={`fpill${quickFrenteFilter === f.id ? " active" : ""}`}
              style={{ "--c": f.cor } as React.CSSProperties}
              onClick={() =>
                setQuickFrenteFilter(quickFrenteFilter === f.id ? "all" : f.id)
              }
            >
              <span className="dot" />
              {f.nome}
            </button>
          ))}
      </div>
      <input
        type="search"
        className="search-in"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="Buscar peça por título ou nota…"
      />
    </div>
  );

  const renderKpis = (list: Peca[], label: string, goalNode: React.ReactNode) => {
    const done = list.filter((p) => DONE.includes(p.status)).length;
    const late = pecas.filter((p) => visible(p) && isLate(p)).length;
    const pct = list.length ? Math.round((done / list.length) * 100) : 0;
    return (
      <div className="kpis">
        <div className="kpi">
          <span>Peças {label}</span>
          <b>{list.length}</b>
        </div>
        <div className="kpi">
          <span>Prontas (agendadas ou postadas)</span>
          <b>
            {done}
            <small> / {list.length}</small>
          </b>
          <div className="kbar">
            <i style={{ width: `${pct}%` }} />
          </div>
        </div>
        {goalNode}
        <div className={`kpi${late ? " alert" : ""}`}>
          <span>Atrasadas</span>
          <b>{late}</b>
        </div>
      </div>
    );
  };

  const renderCard = (p: Peca, showDateInCard = false) => {
    const f = fr(p.frente);
    const late = isLate(p);
    const firstImg = (p.anexos || []).find((a) => a.tipo === "imagem");
    const attCount = (p.anexos || []).length;

    return (
      <div
        key={p.id}
        role="button"
        tabIndex={0}
        draggable
        onDragStart={(e) => handleDragStartPeca(e, p.id)}
        onDragEnd={handleDragEndPeca}
        onClick={(e) => {
          e.stopPropagation();
          openEditPeca(p);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openEditPeca(p);
          }
        }}
        className={`card${p.status === "Postado" ? " done" : ""}${
          late ? " late" : ""
        }${draggedPecaId === p.id ? " dragging" : ""}`}
        style={{ "--c": f.cor } as React.CSSProperties}
        title={`${f.nome} · Clique para abrir ou arraste para mover`}
      >
        <span className="top">
          <span className="av">{ini(f)}</span>
          <span>{p.tipo}</span>
          {showDateInCard ? <span>· {dayLabel(p.data)}</span> : null}
          {p.roteiro || p.promptArte || p.legenda || attCount > 0 ? (
            <span
              className="has"
              title="Possui conteúdo escrito ou anexos"
            >
              {attCount > 0 ? (
                <>
                  <svg className="i" viewBox="0 0 24 24">
                    <path d="m21 11-8.6 8.6a5 5 0 0 1-7-7L14 4a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.3-2.3L15.5 7" />
                  </svg>
                  {attCount}
                </>
              ) : null}
              {p.roteiro ? (
                <svg className="i" viewBox="0 0 24 24">
                  <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5" />
                </svg>
              ) : null}
            </span>
          ) : null}
        </span>

        {firstImg ? (
          <img
            src={firstImg.url}
            alt={firstImg.nome}
            className="card-thumb"
            draggable={false}
          />
        ) : null}

        <span className="t">{p.titulo}</span>

        <div className="card-foot">
          <button
            type="button"
            className="st-btn"
            style={{ "--sc": SCOL[p.status] || "#999" } as React.CSSProperties}
            onClick={(e) => cycleStatusPeca(e, p)}
            title="Clique para avançar o status rapidamente"
          >
            {late ? "Atrasada · " : ""}
            {p.status}
          </button>

          {FC[p.funcao] ? (
            <span
              className="fn"
              style={{ "--fc": FC[p.funcao] } as React.CSSProperties}
            >
              {p.funcao}
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  const renderFunnel = (list: Peca[], legend = true) => {
    const c = FUNC.map(([k, col]) => [
      k,
      col,
      list.filter((p) => p.funcao === k).length,
    ] as const);
    const none = list.filter((p) => !FC[p.funcao]).length;
    return (
      <>
        <div
          className="funnel"
          role="img"
          aria-label={c.map((x) => `${x[2]} ${x[0]}`).join(", ")}
        >
          {c
            .filter((x) => x[2] > 0)
            .map(([k, col, v]) => (
              <i
                key={k}
                style={{ "--fc": col, flex: v } as React.CSSProperties}
                title={`${k}: ${v}`}
              />
            ))}
          {none > 0 ? (
            <i
              style={{ "--fc": "var(--line)", flex: none } as React.CSSProperties}
              title={`Sem função: ${none}`}
            />
          ) : null}
        </div>
        {legend ? (
          <div className="flegend">
            {c.map(([k, col, v]) => (
              <span key={k} style={{ "--fc": col } as React.CSSProperties}>
                {k} <b>{v}</b>
              </span>
            ))}
            {none > 0 ? (
              <span style={{ "--fc": "var(--line)" } as React.CSSProperties}>
                Sem função <b>{none}</b>
              </span>
            ) : null}
          </div>
        ) : null}
      </>
    );
  };

  const renderLrow = (p: Peca, showFrente = true) => {
    const f = fr(p.frente);
    const l = isLate(p);
    return (
      <div
        key={p.id}
        className={`lrow${l ? " late" : ""}`}
        style={{ cursor: "pointer" }}
        onClick={() => openEditPeca(p)}
      >
        <span className="d">{dayLabel(p.data)}</span>
        <span className="av" style={{ "--c": f.cor } as React.CSSProperties}>
          {showFrente ? ini(f) : p.tipo === "Story" ? "St" : p.tipo.slice(0, 2)}
        </span>
        <span className="t">{p.titulo}</span>
        <button
          type="button"
          className="st-btn"
          style={{ "--sc": SCOL[p.status] } as React.CSSProperties}
          onClick={(e) => cycleStatusPeca(e, p)}
          title="Clique para avançar o status"
        >
          {l ? "atrasada · " : ""}
          {p.status}
        </button>
      </div>
    );
  };

  const renderDayCol = (
    d: string,
    i: number,
    ps: Peca[],
    fs: Frente[],
    frId?: string
  ) => {
    const dd = parse(d);
    const dmList = fs.filter(
      (f) =>
        +f.metaStoriesDia > 0 &&
        (i < 5 || ps.some((p) => p.frente === f.id && isStory(p)))
    );
    const md = d.slice(5);
    const tg = new Set(fs.flatMap((f) => f.datas || []));
    const evs = DATAS.filter(([m, , t]) => m === md && t.some((x) => tg.has(x)));

    const accentColor = frId ? fr(frId).cor : undefined;
    const isToday = d === todayS;

    return (
      <section
        key={d}
        onDragOver={(e) => {
          e.preventDefault();
          if (dragOverDate !== d) setDragOverDate(d);
        }}
        onDragLeave={() => {
          if (dragOverDate === d) setDragOverDate(null);
        }}
        onDrop={(e) => handleDropOnDate(e, d)}
        className={`day${isToday ? " today" : ""}${
          d < todayS ? " past" : ""
        }${dragOverDate === d ? " drag-over" : ""}`}
        style={
          accentColor
            ? ({ "--c": accentColor } as React.CSSProperties)
            : undefined
        }
        aria-label={`${DIAS[i]} ${dd.getDate()}`}
      >
        <header>
          <b>
            {DIAS[i]}
            {isToday ? " · hoje" : ""}
          </b>
          <small>
            {dd.getDate()} {MESES_CURTOS[dd.getMonth()]}
          </small>
        </header>

        {evs.map((e, idx) => (
          <div key={idx} className="ev" title="Data comemorativa">
            {e[1]}
          </div>
        ))}

        {dmList.length > 0 ? (
          <div className="dmeta">
            {dmList.map((f) => {
              const n = ps.filter((p) => p.frente === f.id && isStory(p)).length;
              const m = +f.metaStoriesDia;
              return (
                <span
                  key={f.id}
                  className={`dm-pill${n >= m ? " ok" : ""}`}
                  style={{ "--c": f.cor } as React.CSSProperties}
                  title={`Meta diária de Stories de ${f.nome}: ${n} de ${m}`}
                >
                  <span className="dot" />
                  {frId ? "Stories" : ini(f)} {n}/{m}
                </span>
              );
            })}
          </div>
        ) : null}

        {ps.length > 0 ? (
          ps.map((p) => renderCard(p, false))
        ) : evs.length === 0 ? (
          <span className="day-empty">
            {isToday ? "Nada agendado" : "—"}
          </span>
        ) : null}

        <button className="add" onClick={() => openNewPecaModal(d, frId)}>
          {isToday ? "+ Criar peça" : "+ Adicionar"}
        </button>
      </section>
    );
  };

  // ---------- Visão: Semana ----------
  const renderWeekView = () => {
    const days = weekDays();
    const inWeek = pecas.filter(
      (p) => p.data >= days[0] && p.data <= days[6] && visible(p)
    );
    const fs = orderedFrentes.filter(
      (f) =>
        !hidden.has(f.id) &&
        (quickFrenteFilter === "all" || f.id === quickFrenteFilter)
    );

    const todayDateObj = parse(todayS);
    const todayExtenso = `${DIAS_EXTENSO[todayDateObj.getDay()]}, ${todayDateObj.getDate()} de ${
      MESES[todayDateObj.getMonth()]
    } de ${todayDateObj.getFullYear()}`;
    const overdueVisible = pecas
      .filter((p) => visible(p) && isLate(p))
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    const todayAllVisible = pecas.filter(
      (p) => visible(p) && p.data === todayS
    );
    const todayPendingVisible = todayAllVisible.filter(
      (p) => !DONE.includes(p.status)
    );

    let tot = 0;
    let got = 0;
    fs.forEach((f) => {
      const ps = inWeek.filter((p) => p.frente === f.id);
      const st = ps.filter(isStory).length;
      const po = ps.length - st;
      tot += (+f.metaPosts || 0) + (+f.metaStories || 0);
      got +=
        Math.min(po, +f.metaPosts || 0) + Math.min(st, +f.metaStories || 0);
    });
    const gp = tot ? Math.round((got / tot) * 100) : 0;
    const goal = (
      <div className="kpi">
        <span>Metas da semana planejadas</span>
        <b>{gp}%</b>
        <div className="kbar">
          <i style={{ width: `${gp}%` }} />
        </div>
      </div>
    );

    const meter = (v: number, meta: number, c: string) =>
      meta ? (
        <div className="meter" style={{ "--c": c } as React.CSSProperties}>
          <span className="bar">
            <i style={{ width: `${Math.min(100, (v / meta) * 100)}%` }} />
          </span>
          <b className={v >= meta ? "ok" : ""}>
            {v}/{meta}
          </b>
        </div>
      ) : (
        <span className="seg">—</span>
      );

    const up = pecas
      .filter(
        (p) =>
          visible(p) && !DONE.includes(p.status) && (isLate(p) || p.data >= todayS)
      )
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))
      .slice(0, 7);

    const nv = novasIdeias.filter((i) => !hidden.has(i.frente));

    return (
      <>
        <section className="today-hero">
          <div className="today-hero-head">
            <div>
              <h2>Hoje · {todayExtenso}</h2>
              <p>
                {overdueVisible.length > 0
                  ? `${overdueVisible.length} atrasada${overdueVisible.length > 1 ? "s" : ""}`
                  : "Nenhuma atrasada"}
                {" · "}
                {todayAllVisible.length > 0
                  ? `${todayAllVisible.length} agendada${todayAllVisible.length > 1 ? "s" : ""} para hoje`
                  : "nada agendado para hoje ainda"}
                {" · "}
                {fs.length} frente{fs.length === 1 ? "" : "s"} visível
                {fs.length === 1 ? "" : "is"}
              </p>
            </div>
            <div className="today-hero-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => openNewPecaModal(todayS)}
              >
                + Nova peça para hoje
              </button>
              <button
                type="button"
                className="btn-light"
                onClick={() => setView("hoje")}
              >
                Lista de stories →
              </button>
            </div>
          </div>

          <div className="todo-list">
            {overdueVisible.slice(0, 3).map((p) => (
              <div key={p.id} className="todo-item">
                <span className="hero-pill">
                  ⚠ Atrasada · {dayLabel(p.data)}
                </span>
                <b>
                  {p.titulo}
                  <span className="todo-meta">· {fr(p.frente).nome}</span>
                </b>
                <button
                  type="button"
                  className="btn-light"
                  onClick={() => openEditPeca(p)}
                >
                  Abrir roteiro →
                </button>
              </div>
            ))}
            {overdueVisible.length > 3 ? (
              <div className="todo-item">
                <span className="hero-pill empty">
                  +{overdueVisible.length - 3} atrasadas
                </span>
                <b>Veja as demais entregas pendentes na fila abaixo</b>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setView("pipeline");
                    setHomeMode("pipeline");
                  }}
                >
                  Abrir pipeline →
                </button>
              </div>
            ) : null}
            {todayPendingVisible.slice(0, 3).map((p) => (
              <div key={p.id} className="todo-item">
                <span className="hero-pill today-pill">Hoje · {p.tipo}</span>
                <b>
                  {p.titulo}
                  <span className="todo-meta">· {fr(p.frente).nome}</span>
                </b>
                <button
                  type="button"
                  className="btn-light"
                  onClick={() => openEditPeca(p)}
                >
                  Abrir peça →
                </button>
              </div>
            ))}
            {todayAllVisible.length === 0 ? (
              <div className="todo-item">
                <span className="hero-pill empty">Hoje · vazio</span>
                <b>
                  Nada agendado para {pad(todayDateObj.getDate())}/
                  {pad(todayDateObj.getMonth() + 1)} — criar a peça que falta?
                </b>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => openNewPecaModal(todayS)}
                >
                  + Nova peça para hoje
                </button>
              </div>
            ) : overdueVisible.length === 0 &&
              todayPendingVisible.length === 0 ? (
              <div className="todo-item">
                <span className="hero-pill ok">✓ Tudo em dia</span>
                <b>
                  Todas as {todayAllVisible.length} peça
                  {todayAllVisible.length > 1 ? "s" : ""} de hoje já estão
                  encaminhadas.
                </b>
              </div>
            ) : null}
          </div>
        </section>

        {renderSubToolbar()}
        {renderKpis(inWeek, "na semana", goal)}

        {nv.length > 0 ? (
          <button className="inboxbar" onClick={() => setView("ideias")}>
            <svg className="i" viewBox="0 0 24 24">
              <path d="M22 12h-6l-2 3h-4l-2-3H2" />
              <path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z" />
            </svg>
            <span>
              <b>
                {nv.length}{" "}
                {nv.length > 1 ? "ideias na caixa" : "ideia na caixa"}
              </b>{" "}
              prontas para aprovar e jogar na agenda
            </span>
            <span className="go">
              Revisar ideias{" "}
              <svg className="i" viewBox="0 0 24 24">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </span>
          </button>
        ) : null}

        <div className="week">
          {days.map((d, i) =>
            renderDayCol(
              d,
              i,
              inWeek.filter((p) => p.data === d),
              fs
            )
          )}
        </div>

        <div className="two">
          <section className="box">
            <h2>
              Metas da semana por frente <small>feed · stories</small>
            </h2>
            <div className="goals">
              <span className="gh">Frente</span>
              <span className="gh">Feed</span>
              <span className="gh">Stories</span>
              {fs.length > 0 ? (
                fs.map((f) => {
                  const ps = inWeek.filter((p) => p.frente === f.id);
                  const st = ps.filter(isStory).length;
                  return (
                    <React.Fragment key={f.id}>
                      <button
                        className="gname linkbtn"
                        onClick={() => openFrentePage(f.id)}
                      >
                        <span
                          className="av"
                          style={{ "--c": f.cor } as React.CSSProperties}
                        >
                          {ini(f)}
                        </span>
                        <span>{f.nome}</span>
                      </button>
                      {meter(ps.length - st, +f.metaPosts, f.cor)}
                      {meter(st, +f.metaStories, f.cor)}
                    </React.Fragment>
                  );
                })
              ) : (
                <span className="empty">Nenhuma frente visível.</span>
              )}
            </div>
          </section>

          <section className="box">
            <h2>
              Fila de Produção <small>clique no status para avançar</small>
            </h2>
            <div className="list">
              {up.length > 0 ? (
                up.map((p) => renderLrow(p))
              ) : (
                <div className="empty">
                  Tudo em dia! Nenhuma entrega pendente ou atrasada.
                </div>
              )}
            </div>
          </section>
        </div>
      </>
    );
  };

  // ---------- Visão: Pipeline (Kanban por Status) ----------
  const renderPipelineView = () => {
    const days = weekDays();
    const inWeek = pecas.filter(
      (p) => p.data >= days[0] && p.data <= days[6] && visible(p)
    );
    const goal = (
      <div className="kpi">
        <span>Em produção / roteiro</span>
        <b>
          {
            inWeek.filter(
              (p) => p.status === "Roteiro" || p.status === "Produção"
            ).length
          }
        </b>
      </div>
    );

    return (
      <>
        {renderSubToolbar()}
        {renderKpis(inWeek, "na semana", goal)}
        <div className="kanban">
          {STATUS.map((st) => {
            const colPecas = inWeek.filter((p) => p.status === st);
            return (
              <div
                key={st}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStatus !== st) setDragOverStatus(st);
                }}
                onDragLeave={() => {
                  if (dragOverStatus === st) setDragOverStatus(null);
                }}
                onDrop={(e) => handleDropOnStatus(e, st)}
                className={`kcol${dragOverStatus === st ? " drag-over" : ""}`}
              >
                <div className="kcol-head">
                  <span
                    className="st"
                    style={
                      {
                        "--sc": SCOL[st],
                        color: "var(--ink)",
                        fontWeight: 600,
                      } as React.CSSProperties
                    }
                  >
                    {st}
                  </span>
                  <span className="count">{colPecas.length}</span>
                </div>
                {colPecas.map((p) => renderCard(p, true))}
                <button
                  className="add"
                  onClick={() => openNewPecaModal(cursor, undefined, st)}
                >
                  + nova em {st}
                </button>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  // ---------- Visão: Mês ----------
  const renderMonthView = () => {
    const d = parse(cursor);
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    const start = monday(first);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const end = addDays(monday(last), 6);

    const dayCells: string[] = [];
    for (let x = start; x <= end; x = addDays(x, 1)) {
      dayCells.push(fmt(x));
    }

    const mk = monthKey();
    const inMonth = pecas.filter((p) => p.data.startsWith(mk) && visible(p));
    const fs = orderedFrentes.filter(
      (f) =>
        !hidden.has(f.id) &&
        (quickFrenteFilter === "all" || f.id === quickFrenteFilter)
    );
    const setCount = fs.filter((f) => temaOf(f).tema).length;
    const goal = (
      <div className="kpi">
        <span>Frentes com tema definido</span>
        <b>
          {setCount}
          <small> / {fs.length}</small>
        </b>
        <div className="kbar">
          <i
            style={{
              width: `${fs.length ? (setCount / fs.length) * 100 : 0}%`,
            }}
          />
        </div>
      </div>
    );

    const frsWithPosts = fs.filter((f) =>
      inMonth.some((p) => p.frente === f.id)
    );

    return (
      <>
        {renderSubToolbar()}
        {renderKpis(inMonth, "no mês", goal)}
        <div className="month">
          {DIAS.map((x) => (
            <div key={x} className="dow">
              {x}
            </div>
          ))}
          {dayCells.map((s) => {
            const x = parse(s);
            const ps = pecas.filter((p) => p.data === s && visible(p));
            return (
              <div
                key={s}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverDate !== s) setDragOverDate(s);
                }}
                onDragLeave={() => {
                  if (dragOverDate === s) setDragOverDate(null);
                }}
                onDrop={(e) => handleDropOnDate(e, s)}
                onClick={() => openNewPecaModal(s)}
                className={`cell${
                  x.getMonth() !== d.getMonth() ? " out" : ""
                }${s === todayS ? " today" : ""}${
                  dragOverDate === s ? " drag-over" : ""
                }`}
                role="button"
                tabIndex={0}
                aria-label={`${x.getDate()} de ${MESES[x.getMonth()]}`}
              >
                <span className="n">{x.getDate()}</span>
                {ps.slice(0, 4).map((p) => (
                  <span
                    key={p.id}
                    draggable
                    onDragStart={(e) => handleDragStartPeca(e, p.id)}
                    onDragEnd={handleDragEndPeca}
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditPeca(p);
                    }}
                    className={`mini${p.status === "Postado" ? " done" : ""}`}
                    style={{ "--c": fr(p.frente).cor } as React.CSSProperties}
                    title={`${fr(p.frente).nome} · ${p.tipo}: ${p.titulo}`}
                  >
                    <span>{p.titulo}</span>
                  </span>
                ))}
                {ps.length > 4 ? (
                  <span className="more">+{ps.length - 4}</span>
                ) : null}
              </div>
            );
          })}
        </div>

        <section className="box">
          <h2>
            Equilíbrio do funil no mês <small>distribuição por objetivo</small>
          </h2>
          {renderFunnel(inMonth)}
          <div className="frows">
            {frsWithPosts.length > 0 ? (
              frsWithPosts.map((f) => {
                const ps = inMonth.filter((p) => p.frente === f.id);
                return (
                  <React.Fragment key={f.id}>
                    <button
                      className="gname linkbtn"
                      onClick={() => openFrentePage(f.id)}
                    >
                      <span
                        className="av"
                        style={{ "--c": f.cor } as React.CSSProperties}
                      >
                        {ini(f)}
                      </span>
                      <span>{f.nome}</span>
                    </button>
                    <div>{renderFunnel(ps, false)}</div>
                  </React.Fragment>
                );
              })
            ) : (
              <span className="empty">Nenhuma peça no mês.</span>
            )}
          </div>
        </section>
      </>
    );
  };

  // ---------- Card de Ideia ----------
  const renderIdeaCard = (i: Ideia, showFrente = true) => {
    const f = fr(i.frente);
    return (
      <article
        key={i.id}
        className="idea"
        style={{ "--c": f.cor } as React.CSSProperties}
      >
        <div className="itop">
          {showFrente ? (
            <button
              className="fchip"
              style={{ "--c": f.cor } as React.CSSProperties}
              onClick={() => openFrentePage(f.id)}
            >
              <span className="av">{ini(f)}</span>
              {f.nome}
            </button>
          ) : null}
          <span className={`orig o-${i.origem}`}>
            {ORIG[i.origem] || i.origem || ""}
          </span>
        </div>
        <h3>{i.titulo}</h3>
        {i.descricao ? <p>{i.descricao}</p> : null}
        <div className="itags">
          <span className="tag">{i.tipo || "Post"}</span>
          {i.data ? <span className="tag">para {dayLabel(i.data)}</span> : null}
          {FC[i.funcao] ? (
            <span
              className="fn"
              style={{ "--fc": FC[i.funcao] } as React.CSSProperties}
            >
              {i.funcao}
            </span>
          ) : null}
        </div>
        <div className="iact">
          <button
            className="btn primary sm"
            onClick={() => openApproveIdeaModal(i)}
          >
            Aprovar e agendar
          </button>
          <button
            className="btn sm"
            onClick={() => {
              saveIdeia({ ...i, status: "descartada" });
              showToast("Ideia descartada.");
            }}
          >
            Descartar
          </button>
        </div>
      </article>
    );
  };

  // ---------- Visão: Caixa de Ideias ----------
  const renderIdeiasView = () => {
    const fs = orderedFrentes;
    const handleQuickAddIdea = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const tt = String(fd.get("titulo") || "").trim();
      if (!tt) return;
      saveIdeia({
        id: uid("i"),
        frente: String(fd.get("frente") || fs[0]?.id || ""),
        titulo: tt,
        descricao: String(fd.get("descricao") || "").trim(),
        tipo: (fd.get("tipo") as TipoPeca) || "Post",
        funcao: (fd.get("funcao") as FuncaoFunil) || "",
        origem: "lohan",
        status: "nova",
        criadoEm: new Date().toISOString(),
      });
      e.currentTarget.reset();
      showToast("Ideia adicionada à caixa!");
    };

    const hasAnyIdeas = novasIdeias.length > 0;

    return (
      <>
        <p className="fsub" style={{ marginTop: -8 }}>
          Anote ideias rápidas ou gere sugestões com IA baseadas no tom de voz e
          nas datas comemorativas de cada frente. Ao aprovar, ela vira uma peça
          no calendário.
        </p>

        <form className="box quick" onSubmit={handleQuickAddIdea}>
          <h2>Capturar nova ideia</h2>
          <div className="qrow">
            <div className="field">
              <label htmlFor="qi-fr">Frente</label>
              <select id="qi-fr" name="frente">
                {fs.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: 2 }}>
              <label htmlFor="qi-t">Ideia / Gancho</label>
              <input
                id="qi-t"
                name="titulo"
                required
                placeholder="Ex.: bastidores da aula de Blender"
              />
            </div>
            <div className="field">
              <label htmlFor="qi-tp">Tipo</label>
              <select id="qi-tp" name="tipo">
                {TIPOS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="qi-fn">Função</label>
              <select id="qi-fn" name="funcao">
                <option value="">Sem função</option>
                {FUNC.map(([k]) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <button className="btn primary" type="submit">
              Adicionar
            </button>
          </div>
        </form>

        <section className="box">
          <h2>
            Gerar ideias com IA{" "}
            <small>a partir do segmento, tom, tema e datas de cada frente</small>
          </h2>
          {isAiConnected ? (
            <div className="genrow">
              {fs.map((f) => {
                const busy = genBusy["ideias-" + f.id];
                return (
                  <button
                    key={f.id}
                    disabled={busy}
                    className="btn sm"
                    style={{ "--c": f.cor } as React.CSSProperties}
                    onClick={() => gerarIdeiasIA(f)}
                  >
                    <span className="dot2" />
                    {busy ? "Gerando ideias…" : f.nome}
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <span className="seg">
                A IA ainda não está ligada. Conecte sua chave do Gemini ou do
                Claude para gerar ideias reais.
              </span>
              <button
                type="button"
                className="btn sm"
                onClick={() => setSettingsOpen(true)}
              >
                Configurar chave de IA
              </button>
            </div>
          )}
        </section>

        <div className="ideas">
          {hasAnyIdeas ? (
            fs.map((f) => {
              const its = novasIdeias.filter((i) => i.frente === f.id);
              if (!its.length) return null;
              return (
                <React.Fragment key={f.id}>
                  <div className="grouphead">
                    {f.nome} · {its.length}
                  </div>
                  {its.map((i) => renderIdeaCard(i, false))}
                </React.Fragment>
              );
            })
          ) : (
            <div className="box" style={{ gridColumn: "1 / -1" }}>
              <p className="seg" style={{ margin: 0 }}>
                Nenhuma ideia esperando aprovação.
              </p>
            </div>
          )}
        </div>
      </>
    );
  };

  // ---------- Visão: Temas ----------
  const renderTemasView = () => {
    const days = weekDays();
    const mk = monthKey();
    return (
      <>
        <p className="fsub" style={{ marginTop: -8 }}>
          Defina o fio condutor e as pautas prioritárias de cada frente na
          semana ou no mês.
        </p>
        <div className="grid2">
          {CATS.map((c) => {
            const fs = byCat(c).filter((f) => !hidden.has(f.id));
            if (!fs.length) return null;
            return (
              <React.Fragment key={c}>
                <div className="grouphead">{c}</div>
                {fs.map((f) => {
                  const t = temaOf(f);
                  const ps = pecas.filter(
                    (p) =>
                      p.frente === f.id &&
                      (f.ritmoTema === "semana"
                        ? p.data >= days[0] && p.data <= days[6]
                        : p.data.startsWith(mk))
                  );
                  return (
                    <div
                      key={f.id}
                      className="panel"
                      style={{ "--c": f.cor } as React.CSSProperties}
                    >
                      <div className="phead">
                        <span className="av">{ini(f)}</span>
                        <div style={{ flex: 1 }}>
                          <h3>{f.nome}</h3>
                          <div className="seg">
                            Tema{" "}
                            {f.ritmoTema === "semana" ? "semanal" : "mensal"} ·{" "}
                            {periodName(f)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn sm gen"
                          disabled={genBusy["tema-ia-" + f.id]}
                          onClick={() => sugerirTemaIA(f)}
                          title="Sugerir tema e pautas com IA"
                        >
                          {genBusy["tema-ia-" + f.id]
                            ? "Pensando…"
                            : "Sugerir com IA"}
                        </button>
                        <button
                          className="btn sm"
                          onClick={() => openFrentePage(f.id)}
                        >
                          Abrir
                        </button>
                      </div>
                      <div className="field">
                        <label htmlFor={`tema-${f.id}`}>Tema central</label>
                        <input
                          id={`tema-${f.id}`}
                          value={t.tema}
                          onChange={(e) => saveTema(f, "tema", e.target.value)}
                          placeholder="O fio condutor do período"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`pautas-${f.id}`}>
                          Pautas-chave (uma por linha)
                        </label>
                        <textarea
                          id={`pautas-${f.id}`}
                          value={t.pautas}
                          onChange={(e) =>
                            saveTema(f, "pautas", e.target.value)
                          }
                        />
                      </div>
                      {ps.length > 0 ? (
                        renderFunnel(ps)
                      ) : (
                        <span className="seg">Nenhuma peça no período.</span>
                      )}
                    </div>
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>
      </>
    );
  };

  // ---------- Configuração de uma Frente ----------
  const renderFrenteConfigPanel = (f: Frente, inPage: boolean) => {
    const updateField = <K extends keyof Frente>(key: K, val: Frente[K]) => {
      const next: Frente = { ...f, [key]: val };
      if (key === "metaStoriesDia" && Number(val) > 0) {
        next.metaStories = Number(val) * 5;
      }
      saveFrente(next);
    };

    const toggleDataTag = (tagKey: string, checked: boolean) => {
      const s = new Set(f.datas || []);
      if (checked) s.add(tagKey);
      else s.delete(tagKey);
      saveFrente({ ...f, datas: [...s] });
    };

    return (
      <div
        key={f.id}
        className="panel"
        style={{ "--c": f.cor } as React.CSSProperties}
      >
        {inPage ? (
          <h3>Diretrizes e Configurações da Frente</h3>
        ) : (
          <div className="phead">
            <span className="av">{ini(f)}</span>
            <div style={{ flex: 1 }}>
              <span className="tag">{catOf(f)}</span>
              <h3>{f.nome}</h3>
            </div>
            <button className="btn sm" onClick={() => openFrentePage(f.id)}>
              Abrir frente
            </button>
          </div>
        )}
        <div className="row">
          <div className="field">
            <label>Nome</label>
            <input
              value={f.nome}
              onChange={(e) => updateField("nome", e.target.value)}
            />
          </div>
          <div className="field">
            <label>Perfil / @</label>
            <input
              value={f.perfil}
              onChange={(e) => updateField("perfil", e.target.value)}
              placeholder="@perfil"
            />
          </div>
        </div>
        <div className="field">
          <label>Segmento / Posicionamento</label>
          <input
            value={f.segmento}
            onChange={(e) => updateField("segmento", e.target.value)}
          />
        </div>
        <div className="field">
          <label>Tom de voz</label>
          <textarea
            value={f.tom}
            onChange={(e) => updateField("tom", e.target.value)}
            style={{ minHeight: 58 }}
          />
        </div>
        <div className="row">
          <div className="field">
            <label>Meta Feed / semana</label>
            <input
              type="number"
              min={0}
              value={+f.metaPosts || 0}
              onChange={(e) =>
                updateField("metaPosts", Math.max(0, +e.target.value || 0))
              }
            />
          </div>
          <div className="field">
            <label>Meta Stories / semana</label>
            <input
              type="number"
              min={0}
              value={+f.metaStories || 0}
              onChange={(e) =>
                updateField("metaStories", Math.max(0, +e.target.value || 0))
              }
            />
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label>Stories / dia (seg-sex)</label>
            <input
              type="number"
              min={0}
              value={+f.metaStoriesDia || 0}
              onChange={(e) =>
                updateField("metaStoriesDia", Math.max(0, +e.target.value || 0))
              }
            />
          </div>
          <div className="field">
            <label>Ritmo do Tema</label>
            <select
              value={f.ritmoTema}
              onChange={(e) =>
                updateField(
                  "ritmoTema",
                  e.target.value === "semana" ? "semana" : "mes"
                )
              }
            >
              <option value="semana">Por semana</option>
              <option value="mes">Por mês</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>Instruções específicas para a IA</label>
          <textarea
            value={f.diretrizes || ""}
            onChange={(e) => updateField("diretrizes", e.target.value)}
            style={{ minHeight: 84 }}
            placeholder="O que a IA deve priorizar ou evitar ao gerar ideias e roteiros desta frente."
          />
        </div>
        <fieldset className="field tagset">
          <legend>Calendário de causas / datas relevantes</legend>
          <div className="tchecks">
            {TAGS.map(([k, l]) => (
              <label key={k} className="tcheck">
                <input
                  type="checkbox"
                  checked={(f.datas || []).includes(k)}
                  onChange={(e) => toggleDataTag(k, e.target.checked)}
                />{" "}
                {l}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="row">
          <div className="field">
            <label>Categoria</label>
            <select
              value={catOf(f)}
              onChange={(e) =>
                updateField("categoria", e.target.value as CategoriaFrente)
              }
            >
              {CATS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Cor da frente</label>
            <input
              type="color"
              value={f.cor}
              onChange={(e) => updateField("cor", e.target.value)}
              style={{ height: 38, padding: 3 }}
            />
          </div>
        </div>
        <button
          className="btn danger sm"
          style={{ alignSelf: "flex-start" }}
          onClick={() => {
            if (armedDeleteFrente === f.id) {
              const id = f.id;
              setFrentes((prev) => prev.filter((x) => x.id !== id));
              delCloud("frentes", id);
              pecas
                .filter((p) => p.frente === id)
                .forEach((p) => delCloud("pecas", p.id));
              setPecas((prev) => prev.filter((p) => p.frente !== id));
              setArmedDeleteFrente(null);
              if (view === "frente" && curFrenteId === id) {
                setView("semana");
              }
              showToast(`Frente "${f.nome}" removida.`);
            } else {
              setArmedDeleteFrente(f.id);
            }
          }}
        >
          {armedDeleteFrente === f.id
            ? "Confirmar: apaga as peças dela"
            : "Remover frente"}
        </button>
      </div>
    );
  };

  // ---------- Visão: Frentes ----------
  const renderFrentesView = () => (
    <>
      <p className="fsub">
        Posicionamento, tom de voz, metas e instruções de IA de cada frente.
        Clique em Editar para ajustar.
      </p>
      {CATS.map((c) => {
        const fs = byCat(c);
        if (!fs.length) return null;
        return (
          <section key={c} className="flist">
            <div className="grouphead">
              {c} <span>{fs.length}</span>
            </div>
            {fs.map((f) => {
              const open = editFrenteId === f.id;
              return (
                <div
                  key={f.id}
                  className={`frente-row${open ? " open" : ""}`}
                  style={{ "--c": f.cor } as React.CSSProperties}
                >
                  <div className="frente-sum">
                    <span className="av lg">{ini(f)}</span>
                    <div className="frente-id">
                      <b>{f.nome}</b>
                      <span>
                        {[f.perfil, f.segmento].filter(Boolean).join(" · ") ||
                          "Sem perfil e segmento definidos"}
                      </span>
                    </div>
                    <div className="frente-metas">
                      <span>
                        <b>{+f.metaPosts || 0}</b> feed/sem
                      </span>
                      <span>
                        <b>{+f.metaStories || 0}</b> stories/sem
                      </span>
                      <span>
                        tema por {f.ritmoTema === "semana" ? "semana" : "mês"}
                      </span>
                    </div>
                    <div className="frente-act">
                      <button
                        className="btn sm"
                        onClick={() => openFrentePage(f.id)}
                      >
                        Abrir
                      </button>
                      <button
                        className={`btn sm${open ? " primary" : ""}`}
                        onClick={() => setEditFrenteId(open ? null : f.id)}
                        aria-expanded={open}
                      >
                        {open ? "Concluir" : "Editar"}
                      </button>
                    </div>
                  </div>
                  {open ? renderFrenteConfigPanel(f, true) : null}
                </div>
              );
            })}
          </section>
        );
      })}
      <button
        className="addf-row"
        onClick={() => {
          const nova: Frente = {
            id: uid("f"),
            nome: "Nova frente",
            categoria: "Projetos",
            perfil: "",
            segmento: "",
            tom: "",
            cor: "#64748B",
            metaPosts: 1,
            metaStories: 2,
            metaStoriesDia: 0,
            ritmoTema: "mes",
            ordem: frentes.length,
          };
          saveFrente(nova);
          setEditFrenteId(nova.id);
          showToast("Nova frente criada!");
        }}
      >
        + Nova frente <span>cliente, projeto ou canal</span>
      </button>
    </>
  );

  // ---------- Visão: Página Individual da Frente ----------
  const renderFrenteSingleView = (f: Frente) => {
    const days = weekDays();
    const mine = pecas.filter((p) => p.frente === f.id);
    const inWeek = mine.filter((p) => p.data >= days[0] && p.data <= days[6]);
    const st = inWeek.filter(isStory).length;
    const po = inWeek.length - st;
    const mk = monthKey();
    const inMonth = mine.filter((p) => p.data.startsWith(mk));
    const done = inMonth.filter((p) => DONE.includes(p.status)).length;
    const overdueList = mine
      .filter(isLate)
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
    const todayAll = mine.filter((p) => p.data === todayS);
    const todayPending = todayAll.filter((p) => !DONE.includes(p.status));
    const late = overdueList.length;

    const todayDateObj = parse(todayS);
    const todayExtenso = `${DIAS_EXTENSO[todayDateObj.getDay()]}, ${todayDateObj.getDate()} de ${
      MESES[todayDateObj.getMonth()]
    } de ${todayDateObj.getFullYear()}`;
    const wStart = parse(days[0]);
    const wEnd = parse(days[6]);
    const shortWeekRange = `${wStart.getDate()} ${
      MESES_CURTOS[wStart.getMonth()]
    } – ${wEnd.getDate()} ${MESES_CURTOS[wEnd.getMonth()]}`;

    const metaPosts = +f.metaPosts || 0;
    const metaStories = +f.metaStories || 0;
    const faltamFeed = Math.max(0, metaPosts - po);
    const faltamStories = Math.max(0, metaStories - st);
    const faltamTotal = faltamFeed + faltamStories;

    const feedPct = metaPosts
      ? Math.min(100, Math.round((po / metaPosts) * 100))
      : po > 0
      ? 100
      : 0;
    const storiesPct = metaStories
      ? Math.min(100, Math.round((st / metaStories) * 100))
      : st > 0
      ? 100
      : 0;
    const mesPct = inMonth.length
      ? Math.min(100, Math.round((done / inMonth.length) * 100))
      : 0;

    const T = temaOf(f);
    const its = novasIdeias.filter((i) => i.frente === f.id);
    const upFuture = mine
      .filter((p) => !DONE.includes(p.status) && p.data > todayS)
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))
      .slice(0, 6);
    const dProx = proxDatas(f, 60);
    const busyIdeias = genBusy["ideias-" + f.id];
    const mSnap = f.metricas || {
      seguidores: 0,
      alcance: 0,
      engajamento: 0,
      viewsStories: 0,
    };

    const heroStyle = {
      "--hero-bg": `color-mix(in srgb, ${f.cor} 76%, #051c15)`,
      "--hero-ink": `color-mix(in srgb, ${f.cor} 82%, #051c15)`,
    } as React.CSSProperties;

    return (
      <>
        {/* 1. O QUE FAZER HOJE — única prioridade, no topo */}
        <section className="today-hero" style={heroStyle}>
          <div className="today-hero-head">
            <div>
              <h2>Hoje · {todayExtenso}</h2>
              <p>
                {f.nome}
                {f.segmento ? ` — ${f.segmento}` : ""}
                {f.perfil ? ` · ${f.perfil}` : ""}
                {f.tom ? ` · ${f.tom}` : ""}
              </p>
            </div>
            <div className="today-hero-actions">
              <button
                type="button"
                className="btn-light"
                onClick={() => openNewPecaModal(todayS, f.id)}
              >
                + Nova peça
              </button>
            </div>
          </div>

          <div className="todo-list">
            {overdueList.map((p) => (
              <div key={p.id} className="todo-item">
                <span className="hero-pill">
                  ⚠ Atrasada · {dayLabel(p.data)}
                </span>
                <b>{p.titulo}</b>
                <button
                  type="button"
                  className="btn-light"
                  onClick={() => openEditPeca(p)}
                >
                  Abrir roteiro →
                </button>
              </div>
            ))}

            {todayPending.map((p) => (
              <div key={p.id} className="todo-item">
                <span className="hero-pill today-pill">Hoje · {p.tipo}</span>
                <b>{p.titulo}</b>
                <button
                  type="button"
                  className="btn-light"
                  onClick={() => openEditPeca(p)}
                >
                  Abrir roteiro →
                </button>
              </div>
            ))}

            {todayAll.length === 0 ? (
              <div className="todo-item">
                <span className="hero-pill empty">Hoje · vazio</span>
                <b>
                  Nada agendado para {pad(todayDateObj.getDate())}/
                  {pad(todayDateObj.getMonth() + 1)} — criar a peça que falta?
                </b>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => openNewPecaModal(todayS, f.id)}
                >
                  + Nova peça para hoje
                </button>
              </div>
            ) : overdueList.length === 0 && todayPending.length === 0 ? (
              <div className="todo-item">
                <span className="hero-pill ok">✓ Tudo em dia</span>
                <b>
                  Nenhuma peça atrasada e as entregas de hoje já estão
                  encaminhadas.
                </b>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => openNewPecaModal(todayS, f.id)}
                >
                  + Nova peça extra
                </button>
              </div>
            ) : null}
          </div>
        </section>

        {/* 2. PROGRESSO DA SEMANA + CAIXA DE IDEIAS */}
        <div className="dash-grid">
          <section
            className="dash-card"
            style={{ "--c": f.cor } as React.CSSProperties}
          >
            <div className="dash-card-head">
              <h3>
                Progresso da semana <small>{shortWeekRange}</small>
              </h3>
            </div>
            <div className="progress-row">
              <span>Feed</span>
              <div className="pbar">
                <i
                  className={feedPct > 0 && feedPct < 100 ? "partial" : ""}
                  style={{ width: `${feedPct}%` }}
                />
              </div>
              <b>
                {po} / {metaPosts}
              </b>
            </div>
            <div className="progress-row">
              <span>Stories</span>
              <div className="pbar">
                <i
                  className={
                    storiesPct > 0 && storiesPct < 100 ? "partial" : ""
                  }
                  style={{ width: `${storiesPct}%` }}
                />
              </div>
              <b>
                {st} / {metaStories}
              </b>
            </div>
            <div className="progress-row">
              <span>No mês</span>
              <div className="pbar">
                <i style={{ width: `${mesPct}%` }} />
              </div>
              <b>
                {done} / {inMonth.length}
              </b>
            </div>
            <p className="dash-subnote">
              {faltamTotal > 0
                ? `Faltam ${faltamTotal} peça${
                    faltamTotal > 1 ? "s" : ""
                  } para fechar a semana.${
                    late > 0
                      ? ` Você tem ${late} atrasada${
                          late > 1 ? "s" : ""
                        } acima.`
                      : ""
                  }`
                : metaPosts + metaStories > 0
                ? `Meta da semana batida!${
                    late > 0
                      ? ` Ainda há ${late} atrasada${
                          late > 1 ? "s" : ""
                        } acima para resolver.`
                      : ""
                  }`
                : "Defina suas metas semanais nas configurações abaixo."}
            </p>
          </section>

          <section
            className="dash-card"
            style={{ "--c": f.cor } as React.CSSProperties}
          >
            <div className="dash-card-head">
              <h3>
                Caixa de ideias{" "}
                <small>
                  {its.length} desta frente
                  {nvCount !== its.length ? ` · ${nvCount} no total` : ""}
                </small>
              </h3>
              {isAiConnected ? (
                <button
                  type="button"
                  className="btn gen sm"
                  disabled={busyIdeias}
                  onClick={() => gerarIdeiasIA(f)}
                >
                  <svg className="i" viewBox="0 0 24 24">
                    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
                  </svg>
                  {busyIdeias ? "Gerando…" : "Gerar com IA"}
                </button>
              ) : null}
            </div>

            {dProx.length > 0 ? (
              <div className="datas" style={{ marginBottom: 8 }}>
                {dProx.slice(0, 4).map((x, idx) => (
                  <span key={idx} className="dchip">
                    <b>
                      {x.data.slice(8)}/{x.data.slice(5, 7)}
                    </b>
                    {x.nome}
                  </span>
                ))}
              </div>
            ) : null}

            {!isAiConnected ? (
              <p className="dash-subnote" style={{ marginTop: 0 }}>
                IA desconectada.{" "}
                <button
                  type="button"
                  className="tema-inline-link"
                  onClick={() => setSettingsOpen(true)}
                >
                  Configurar chave nas Configurações
                </button>
              </p>
            ) : null}

            <div className="mini-ideas">
              {its.length > 0 ? (
                its.slice(0, 4).map((i) => renderIdeaCard(i, false))
              ) : (
                <div className="idea" style={{ color: "var(--muted)" }}>
                  💡 Nenhuma ideia aguardando para {f.nome}.{" "}
                  {nvCount > 0 ? (
                    <button
                      type="button"
                      className="tema-inline-link"
                      onClick={() => setView("ideias")}
                    >
                      Ver {nvCount} na caixa geral →
                    </button>
                  ) : null}
                </div>
              )}
              {its.length > 4 ? (
                <button
                  type="button"
                  className="tema-inline-link"
                  style={{ alignSelf: "flex-start", marginTop: 4 }}
                  onClick={() => setView("ideias")}
                >
                  Ver todas as {its.length} ideias desta frente →
                </button>
              ) : null}
            </div>
          </section>
        </div>

        {/* 3. MÉTRICAS */}
        <section className="metrics" aria-label="Métricas da frente">
          <button
            type="button"
            className="metric"
            onClick={() => setView("metricas")}
            title="Clique para editar métricas"
          >
            <b>{mSnap.seguidores.toLocaleString("pt-BR")}</b>
            <span>seguidores</span>
          </button>
          <button
            type="button"
            className="metric"
            onClick={() => setView("metricas")}
            title="Clique para editar métricas"
          >
            <b>{mSnap.alcance.toLocaleString("pt-BR")}</b>
            <span>alcance · 30 dias</span>
          </button>
          <button
            type="button"
            className="metric"
            onClick={() => setView("metricas")}
            title="Clique para editar métricas"
          >
            <b>{String(mSnap.engajamento).replace(".", ",")}%</b>
            <span>engajamento</span>
          </button>
          <button
            type="button"
            className="metric"
            onClick={() => setView("metricas")}
            title="Clique para editar métricas"
          >
            <b>{mSnap.viewsStories.toLocaleString("pt-BR")}</b>
            <span>views de stories</span>
          </button>
        </section>

        {/* 4. CALENDÁRIO COMPACTO + TEMA DO PERÍODO */}
        <section
          className="dash-card"
          style={{ "--c": f.cor } as React.CSSProperties}
        >
          <div className="dash-card-head">
            <h3>
              Semana · {periodLabelWeek()}
            </h3>
            <div className="ctrls">
              <button
                type="button"
                className="btn icon"
                onClick={() => navigatePeriod(-1)}
                aria-label="Semana anterior"
              >
                <svg className="i" viewBox="0 0 24 24">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                className="btn sm"
                onClick={() => navigatePeriod(0)}
              >
                Esta semana
              </button>
              <button
                type="button"
                className="btn icon"
                onClick={() => navigatePeriod(1)}
                aria-label="Próxima semana"
              >
                <svg className="i" viewBox="0 0 24 24">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </div>
          </div>

          <div className="week">
            {days.map((d, i) =>
              renderDayCol(
                d,
                i,
                inWeek.filter((p) => p.data === d),
                [f],
                f.id
              )
            )}
          </div>

          <div className="tema-inline">
            <div className="tema-inline-bar">
              <span>
                Tema {f.ritmoTema === "semana" ? "da semana" : "do mês"} (
                {periodName(f)}):{" "}
                {T.tema ? (
                  <b>{T.tema}</b>
                ) : (
                  <>
                    ainda vazio —{" "}
                    <button
                      type="button"
                      className="tema-inline-link"
                      onClick={() => setTemaInlineOpen(true)}
                    >
                      definir tema de {periodName(f)}
                    </button>
                  </>
                )}
              </span>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button
                  type="button"
                  className="btn sm gen"
                  disabled={genBusy["tema-ia-" + f.id]}
                  onClick={() => {
                    setTemaInlineOpen(true);
                    sugerirTemaIA(f);
                  }}
                >
                  {genBusy["tema-ia-" + f.id]
                    ? "Gerando…"
                    : "Sugerir tema com IA"}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setTemaInlineOpen((v) => !v)}
                >
                  {temaInlineOpen ? "Ocultar tema" : "Editar tema e funil"}
                </button>
              </div>
            </div>

            {temaInlineOpen ? (
              <div className="tema-inline-editor">
                <div className="field">
                  <label>Tema ({periodName(f)})</label>
                  <input
                    value={T.tema}
                    onChange={(e) => saveTema(f, "tema", e.target.value)}
                    placeholder="O fio condutor do período"
                  />
                </div>
                <div className="field">
                  <label>Função dos posts no mês</label>
                  {renderFunnel(inMonth)}
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label>Pautas (uma por linha)</label>
                  <textarea
                    value={T.pautas}
                    onChange={(e) => saveTema(f, "pautas", e.target.value)}
                    style={{ minHeight: 68 }}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {upFuture.length > 0 ? (
          <section className="dash-card">
            <div className="dash-card-head">
              <h3>
                Próximas entregas <small>desta frente</small>
              </h3>
            </div>
            <div className="list">
              {upFuture.map((p) => renderLrow(p, false))}
            </div>
          </section>
        ) : null}

        {/* 5. DIRETRIZES RECOLHIDAS — não ocupam mais uma tela inteira */}
        <details className="frente-details">
          <summary>
            <span>
              Diretrizes e configurações da frente
              <span className="sum-preview">
                {[f.perfil, f.segmento].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="sum-chevron">Editar ▾</span>
          </summary>
          {renderFrenteConfigPanel(f, true)}
        </details>
      </>
    );
  };

  // ---------- Visão: Aba de Métricas ----------
  const renderMetricasView = () => {
    const fs = orderedFrentes;
    const totalSeguidores = fs.reduce(
      (acc, f) => acc + (f.metricas?.seguidores || 0),
      0
    );
    const totalAlcance = fs.reduce(
      (acc, f) => acc + (f.metricas?.alcance || 0),
      0
    );
    const avgEng =
      fs.length > 0
        ? (
            fs.reduce((acc, f) => acc + (f.metricas?.engajamento || 0), 0) /
            fs.length
          ).toFixed(1)
        : "0.0";

    const mk = monthKey();
    const inMonth = pecas.filter((p) => p.data.startsWith(mk));
    const concluidasMes = inMonth.filter((p) => DONE.includes(p.status)).length;
    const pctMes = inMonth.length
      ? Math.round((concluidasMes / inMonth.length) * 100)
      : 0;

    const updateMetricaFrente = (
      f: Frente,
      key:
        | "seguidores"
        | "alcance"
        | "engajamento"
        | "viewsStories"
        | "cliquesLink",
      val: number
    ) => {
      const atual = f.metricas || {
        seguidores: 0,
        alcance: 0,
        engajamento: 0,
        viewsStories: 0,
        cliquesLink: 0,
      };
      saveFrente({
        ...f,
        metricas: {
          ...atual,
          [key]: val,
          atualizadoEm: todayS,
        },
      });
    };

    const topPecas = pecas
      .filter(
        (p) =>
          (p.metricasPeca?.alcance || 0) > 0 ||
          (p.metricasPeca?.curtidas || 0) > 0 ||
          p.status === "Postado"
      )
      .sort(
        (a, b) =>
          (b.metricasPeca?.alcance || 0) +
          (b.metricasPeca?.curtidas || 0) * 10 -
          ((a.metricasPeca?.alcance || 0) + (a.metricasPeca?.curtidas || 0) * 10)
      )
      .slice(0, 6);

    return (
      <>
        <p className="fsub" style={{ marginTop: -8 }}>
          Acompanhamento de crescimento, alcance, engajamento e execução
          editorial de cada canal.
        </p>

        <div className="kpis">
          <div className="kpi">
            <span>Audiência somada (Seguidores)</span>
            <b>{totalSeguidores.toLocaleString("pt-BR")}</b>
          </div>
          <div className="kpi">
            <span>Alcance total (últimos 30 dias)</span>
            <b>{totalAlcance.toLocaleString("pt-BR")}</b>
          </div>
          <div className="kpi">
            <span>Taxa média de engajamento</span>
            <b>{avgEng}%</b>
          </div>
          <div className="kpi">
            <span>Execução no mês ({MESES[parse(cursor).getMonth()]})</span>
            <b>
              {concluidasMes}
              <small> / {inMonth.length} peças</small>
            </b>
            <div className="kbar">
              <i style={{ width: `${pctMes}%` }} />
            </div>
          </div>
        </div>

        <section className="box" style={{ overflowX: "auto" }}>
          <h2>
            Indicadores por Frente{" "}
            <small>clique nos números para atualizar</small>
          </h2>
          <table className="mtable">
            <thead>
              <tr>
                <th>Frente</th>
                <th>Seguidores</th>
                <th>Alcance (30d)</th>
                <th>Engajamento (%)</th>
                <th>Views Stories</th>
                <th>Cliques / Links</th>
                <th>Peças no mês</th>
              </tr>
            </thead>
            <tbody>
              {fs.map((f) => {
                const m = f.metricas || {
                  seguidores: 0,
                  alcance: 0,
                  engajamento: 0,
                  viewsStories: 0,
                  cliquesLink: 0,
                };
                const psMes = inMonth.filter((p) => p.frente === f.id);
                const doneMes = psMes.filter((p) =>
                  DONE.includes(p.status)
                ).length;
                return (
                  <tr key={f.id}>
                    <td>
                      <button
                        className="gname linkbtn"
                        onClick={() => openFrentePage(f.id)}
                      >
                        <span
                          className="av"
                          style={{ "--c": f.cor } as React.CSSProperties}
                        >
                          {ini(f)}
                        </span>
                        <span>
                          <b>{f.nome}</b>
                        </span>
                      </button>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={m.seguidores}
                        onChange={(e) =>
                          updateMetricaFrente(
                            f,
                            "seguidores",
                            Math.max(0, +e.target.value || 0)
                          )
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={m.alcance}
                        onChange={(e) =>
                          updateMetricaFrente(
                            f,
                            "alcance",
                            Math.max(0, +e.target.value || 0)
                          )
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={m.engajamento}
                        onChange={(e) =>
                          updateMetricaFrente(
                            f,
                            "engajamento",
                            Math.max(0, parseFloat(e.target.value) || 0)
                          )
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={m.viewsStories}
                        onChange={(e) =>
                          updateMetricaFrente(
                            f,
                            "viewsStories",
                            Math.max(0, +e.target.value || 0)
                          )
                        }
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        value={m.cliquesLink || 0}
                        onChange={(e) =>
                          updateMetricaFrente(
                            f,
                            "cliquesLink",
                            Math.max(0, +e.target.value || 0)
                          )
                        }
                      />
                    </td>
                    <td>
                      <span style={{ fontFamily: "var(--mono)", fontWeight: 700 }}>
                        {doneMes}/{psMes.length}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <div className="two">
          <section className="box">
            <h2>
              Distribuição por Formato <small>todas as peças</small>
            </h2>
            <div className="goals">
              <span className="gh">Formato</span>
              <span className="gh">Volume</span>
              <span className="gh">Concluídas</span>
              {TIPOS.map((tipo) => {
                const allTipo = pecas.filter((p) => p.tipo === tipo);
                const doneTipo = allTipo.filter((p) =>
                  DONE.includes(p.status)
                ).length;
                const pct = pecas.length
                  ? Math.round((allTipo.length / pecas.length) * 100)
                  : 0;
                return (
                  <React.Fragment key={tipo}>
                    <div className="gname">
                      <b>{tipo}</b>
                    </div>
                    <div
                      className="meter"
                      style={{ "--c": "var(--accent)" } as React.CSSProperties}
                    >
                      <span className="bar">
                        <i style={{ width: `${pct}%` }} />
                      </span>
                      <b>{allTipo.length}</b>
                    </div>
                    <div
                      className="meter"
                      style={{ "--c": "var(--good)" } as React.CSSProperties}
                    >
                      <span className="bar">
                        <i
                          style={{
                            width: `${
                              allTipo.length
                                ? Math.round((doneTipo / allTipo.length) * 100)
                                : 0
                            }%`,
                          }}
                        />
                      </span>
                      <b>
                        {doneTipo}/{allTipo.length}
                      </b>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </section>

          <section className="box">
            <h2>
              Equilíbrio Geral do Funil <small>{pecas.length} peças</small>
            </h2>
            {renderFunnel(pecas)}
            <div style={{ marginTop: 8 }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>
                Peças postadas / com destaque
              </div>
              <div className="list">
                {topPecas.length > 0 ? (
                  topPecas.map((p) => renderLrow(p, true))
                ) : (
                  <div className="empty">
                    Nenhuma peça marcada como Postado ainda.
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </>
    );
  };

  // ---------- Estúdio da Peça (Organizado em Abas Funcionais) ----------
  const renderPecaSingleView = (p: Peca) => {
    const f = fr(p.frente);
    const s = weekDays(p.data);
    const others = pecas
      .filter(
        (x) =>
          x.frente === p.frente &&
          x.id !== p.id &&
          x.data >= s[0] &&
          x.data <= s[6]
      )
      .sort((a, b) => (a.data < b.data ? -1 : 1));

    const updatePecaField = <K extends keyof Peca>(key: K, val: Peca[K]) => {
      if (key === "data" && !val) return;
      const next: Peca = { ...p, [key]: val };
      if (key === "data") setCursor(String(val));
      savePeca(next);
    };

    const wordCount = (txt?: string) =>
      txt && txt.trim() ? txt.trim().split(/\s+/).length : 0;
    const estSeconds = (txt?: string) =>
      Math.max(0, Math.round((wordCount(txt) / 140) * 60));

    const renderDeliverableBox = (
      campo: "roteiro" | "promptArte" | "legenda",
      label: string,
      placeholder: string,
      minHeight: number
    ) => {
      const busy = genBusy[p.id + campo];
      const val = p[campo] || "";
      const wc = wordCount(val);
      return (
        <section className="box deliv">
          <div className="dhead">
            <div>
              <h2>{label}</h2>
              {wc > 0 ? (
                <span className="seg" style={{ fontSize: 11 }}>
                  {wc} palavras · {val.length} caracteres
                  {campo === "roteiro" &&
                  (p.tipo === "Reels" || p.tipo === "Story")
                    ? ` · ~${estSeconds(val)}s de fala`
                    : ""}
                </span>
              ) : null}
            </div>
            <div className="dact">
              <button
                className="btn sm gen"
                disabled={busy}
                onClick={() => gerarEntregaIA(p, campo)}
              >
                <svg className="i" viewBox="0 0 24 24">
                  <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
                </svg>
                {busy
                  ? "Gerando…"
                  : !isAiConnected
                  ? "Conectar IA"
                  : val
                  ? "Gerar de novo"
                  : "Gerar com IA"}
              </button>
              <button
                className="btn sm"
                onClick={() => {
                  if (!val) return;
                  navigator.clipboard
                    .writeText(val)
                    .then(() => showToast("Texto copiado!"));
                }}
              >
                Copiar
              </button>
            </div>
          </div>
          <textarea
            value={val}
            onChange={(e) => updatePecaField(campo, e.target.value)}
            style={{ minHeight }}
            placeholder={placeholder}
          />
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 6,
              alignItems: "center",
              paddingTop: 2,
            }}
          >
            <span className="tag" style={{ marginRight: 2 }}>
              Refinar com IA:
            </span>
            {[
              ["Gancho mais forte", "Melhore a abertura/gancho inicial para prender nos primeiros 3 segundos"],
              ["Mais curto e direto", "Enxugue o texto deixando mais direto ao ponto e sem enrolação"],
              ["Mais pessoal e natural", "Deixe com tom de conversa falada em primeira pessoa, bem natural"],
              ...(campo === "roteiro"
                ? [
                    [
                      "Virar sequência de Stories",
                      "Adapte este conteúdo em uma sequência de 3 a 4 telas de Stories com enquete ou caixa de perguntas",
                    ],
                  ]
                : []),
            ].map(([labelChip, instr]) => (
              <button
                key={labelChip}
                type="button"
                className="fpill"
                disabled={Boolean(genBusy[p.id + "-refine-" + campo])}
                onClick={() => refinarEntregaIA(p, campo, instr)}
              >
                {labelChip}
              </button>
            ))}
            <div style={{ display: "flex", gap: 4, flex: 1, minWidth: 200 }}>
              <input
                value={customRefineInput[campo] || ""}
                onChange={(e) =>
                  setCustomRefineInput((prev) => ({
                    ...prev,
                    [campo]: e.target.value,
                  }))
                }
                placeholder="Ou peça um ajuste específico para a IA…"
                style={{
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  borderRadius: 7,
                  padding: "4px 8px",
                  fontSize: 12,
                  flex: 1,
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    refinarEntregaIA(p, campo, customRefineInput[campo] || "");
                  }
                }}
              />
              {customRefineInput[campo]?.trim() ? (
                <button
                  type="button"
                  className="btn sm gen"
                  disabled={Boolean(genBusy[p.id + "-refine-" + campo])}
                  onClick={() =>
                    refinarEntregaIA(p, campo, customRefineInput[campo] || "")
                  }
                >
                  {genBusy[p.id + "-refine-" + campo] ? "…" : "Aplicar"}
                </button>
              ) : null}
            </div>
          </div>
        </section>
      );
    };

    const anexos = p.anexos || [];
    const mp = p.metricasPeca || {};

    return (
      <>
        {/* Barra de Status Stepper + Ações de Copiloto IA da Peça */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            className="status-stepper"
            role="group"
            aria-label="Etapa da peça"
            style={{ flex: 1 }}
          >
            {STATUS.map((st) => (
              <button
                key={st}
                type="button"
                className={`step-pill${p.status === st ? " active" : ""}`}
                style={{ "--sc": SCOL[st] } as React.CSSProperties}
                onClick={() => {
                  updatePecaField("status", st);
                  showToast(`Status alterado para ${st}`);
                }}
              >
                <span className="sdot" />
                {st}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn gen"
              disabled={Boolean(genBusy[p.id + "-fullpack"])}
              onClick={() => gerarPacoteCompletoIA(p)}
              title="Gera Roteiro, Prompt de Arte e Legenda de uma só vez"
            >
              {genBusy[p.id + "-fullpack"]
                ? "Gerando pacote completo…"
                : "Gerar tudo com IA (roteiro, arte e legenda)"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (!repurposeFrente) {
                  const other = orderedFrentes.find((x) => x.id !== p.frente);
                  if (other) setRepurposeFrente(other.id);
                }
                setRepurposeOpen(!repurposeOpen);
              }}
              title="Multiplicar e adaptar esta pauta para outra frente (ex.: LinkedIn ou Stories)"
            >
              Adaptar para outra frente
            </button>
          </div>
        </div>

        {repurposeOpen ? (
          <section
            className="box"
            style={{
              borderColor: "color-mix(in srgb, #7c4ddb 40%, var(--line))",
              background: "color-mix(in srgb, #7c4ddb 4%, var(--surface))",
            }}
          >
            <h2>
              Multiplicar conteúdo para outra frente{" "}
              <small>
                a IA reescreve o roteiro e a legenda no tom de voz da frente de
                destino
              </small>
            </h2>
            <div className="qrow">
              <div className="field">
                <label>Frente de destino</label>
                <select
                  value={
                    repurposeFrente ||
                    orderedFrentes.find((x) => x.id !== p.frente)?.id ||
                    p.frente
                  }
                  onChange={(e) => setRepurposeFrente(e.target.value)}
                >
                  {orderedFrentes.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.nome} ({x.perfil || x.categoria})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Novo formato</label>
                <select
                  value={repurposeTipo}
                  onChange={(e) => setRepurposeTipo(e.target.value as TipoPeca)}
                >
                  {TIPOS.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="btn primary"
                disabled={Boolean(genBusy[p.id + "-repurpose"])}
                onClick={() => adaptarPecaOutraFrenteIA(p)}
              >
                {genBusy[p.id + "-repurpose"]
                  ? "Adaptando com IA…"
                  : "Criar peça adaptada"}
              </button>
            </div>
          </section>
        ) : null}

        <div className="pgrid">
          <div className="pmain">
            {/* Abas do Estúdio da Peça */}
            <div className="studio-tabs">
              <button
                type="button"
                className={`stab${studioTab === "roteiro" ? " active" : ""}`}
                onClick={() => setStudioTab("roteiro")}
              >
                Roteiro e briefing
                {p.roteiro ? <span className="ok-dot" /> : null}
              </button>
              {p.tipo !== "Artigo" ? (
                <button
                  type="button"
                  className={`stab${studioTab === "arte" ? " active" : ""}`}
                  onClick={() => setStudioTab("arte")}
                >
                  Arte e anexos ({anexos.length})
                  {p.promptArte || anexos.length > 0 ? (
                    <span className="ok-dot" />
                  ) : null}
                </button>
              ) : null}
              <button
                type="button"
                className={`stab${studioTab === "legenda" ? " active" : ""}`}
                onClick={() => setStudioTab("legenda")}
              >
                Legenda
                {p.legenda ? <span className="ok-dot" /> : null}
              </button>
              <button
                type="button"
                className={`stab${studioTab === "resultados" ? " active" : ""}`}
                onClick={() => setStudioTab("resultados")}
              >
                Resultados
                {(mp.alcance || 0) > 0 ? <span className="ok-dot" /> : null}
              </button>
              <button
                type="button"
                className={`stab${studioTab === "tudo" ? " active" : ""}`}
                style={{ marginLeft: "auto" }}
                onClick={() => setStudioTab("tudo")}
              >
                Ver tudo junto
              </button>
            </div>

            {/* ABA 1: Roteiro & Notas */}
            {studioTab === "roteiro" || studioTab === "tudo" ? (
              <>
                <section className="box">
                  <div className="field">
                    <label>Título da peça</label>
                    <input
                      value={p.titulo}
                      onChange={(e) =>
                        updatePecaField("titulo", e.target.value)
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Ideia, briefing e notas de contexto</label>
                    <textarea
                      value={p.notas}
                      onChange={(e) => updatePecaField("notas", e.target.value)}
                      style={{ minHeight: 74 }}
                      placeholder="O que você quer dizer, referências, pedidos do cliente."
                    />
                  </div>
                </section>

                {p.tipo === "Story" ? (
                  <StoryFields p={p} onChange={savePeca} />
                ) : null}

                {renderDeliverableBox(
                  "roteiro",
                  p.tipo === "Story"
                    ? "Sequência de Stories (tela a tela)"
                    : p.tipo === "Artigo"
                    ? "Texto completo do artigo / post"
                    : p.tipo === "Reels"
                    ? "Roteiro do Vídeo (Gancho, Cenas e CTA)"
                    : p.tipo === "Carrossel"
                    ? "Texto página a página do Carrossel"
                    : "Texto da Peça",
                  "Escreva ou gere com IA o roteiro, falas ou estrutura de slides.",
                  300
                )}
              </>
            ) : null}

            {/* ABA 2: Arte & Arquivos de Referência */}
            {(studioTab === "arte" || studioTab === "tudo") &&
            p.tipo !== "Artigo" ? (
              <>
                {renderDeliverableBox(
                  "promptArte",
                  "Direção de Arte & Prompt de Imagem",
                  "Texto da arte, composição, paleta sugerida e prompt em inglês.",
                  220
                )}

                <section className="box">
                  <h2>
                    Arquivos, Artes & Referências Visuais{" "}
                    <small>{anexos.length} anexado(s)</small>
                  </h2>

                  <label
                    className="att-drop"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleUploadFiles(e.dataTransfer.files, p);
                    }}
                  >
                    <input
                      type="file"
                      multiple
                      accept="image/*,video/*,.pdf,.doc,.docx"
                      style={{ display: "none" }}
                      onChange={(e) => handleUploadFiles(e.target.files, p)}
                    />
                    <b>Clique para enviar imagens/arquivos</b> ou arraste aqui
                    <div style={{ fontSize: 11, marginTop: 3 }}>
                      Prints de referência, artes prontas ou PDFs
                    </div>
                  </label>

                  <div className="qrow">
                    <div className="field">
                      <label>Nome da Referência</label>
                      <input
                        value={novoLinkNome}
                        onChange={(e) => setNovoLinkNome(e.target.value)}
                        placeholder="Ex.: Pasta Drive / Link Figma"
                      />
                    </div>
                    <div className="field" style={{ flex: 2 }}>
                      <label>URL (Drive, Figma, Instagram, etc.)</label>
                      <input
                        value={novoLinkUrl}
                        onChange={(e) => setNovoLinkUrl(e.target.value)}
                        placeholder="https://..."
                      />
                    </div>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        const u = novoLinkUrl.trim();
                        if (!u) return;
                        const novo: AnexoPeca = {
                          id: uid("link"),
                          nome: novoLinkNome.trim() || u,
                          tipo: "link",
                          url: u,
                          criadoEm: new Date().toISOString(),
                        };
                        updatePecaField("anexos", [...anexos, novo]);
                        setNovoLinkUrl("");
                        setNovoLinkNome("");
                        showToast("Link adicionado!");
                      }}
                    >
                      + Adicionar
                    </button>
                  </div>

                  {anexos.length > 0 ? (
                    <div className="att-grid">
                      {anexos.map((att) => (
                        <div key={att.id} className="att-item">
                          <div
                            className="att-preview"
                            onClick={() => {
                              if (att.tipo === "imagem") {
                                setLightboxAnexo(att);
                              } else {
                                window.open(
                                  att.url,
                                  "_blank",
                                  "noopener,noreferrer"
                                );
                              }
                            }}
                          >
                            {att.tipo === "imagem" ? (
                              <img src={att.url} alt={att.nome} />
                            ) : (
                              <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                                {att.tipo === "link"
                                  ? "Abrir link"
                                  : `${att.tipo}`}
                              </span>
                            )}
                          </div>
                          <div className="att-meta">
                            <span title={att.nome}>{att.nome}</span>
                            <button
                              type="button"
                              className="att-del"
                              onClick={() => {
                                updatePecaField(
                                  "anexos",
                                  anexos.filter((x) => x.id !== att.id)
                                );
                                showToast("Anexo removido.");
                              }}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </section>
              </>
            ) : null}

            {/* ABA 3: Legenda */}
            {studioTab === "legenda" || studioTab === "tudo" ? (
              renderDeliverableBox(
                "legenda",
                "Legenda & Hashtags",
                "Primeira linha gancho, desenvolvimento curto, CTA e hashtags.",
                220
              )
            ) : null}

            {/* ABA 4: Resultados Pós-Post */}
            {studioTab === "resultados" || studioTab === "tudo" ? (
              <section className="box">
                <h2>
                  Desempenho da Peça <small>após a publicação</small>
                </h2>
                <div className="row">
                  <div className="field">
                    <label>Alcance / Visualizações</label>
                    <input
                      type="number"
                      min={0}
                      value={mp.alcance || ""}
                      placeholder="0"
                      onChange={(e) =>
                        updatePecaField("metricasPeca", {
                          ...mp,
                          alcance: Math.max(0, +e.target.value || 0),
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Curtidas</label>
                    <input
                      type="number"
                      min={0}
                      value={mp.curtidas || ""}
                      placeholder="0"
                      onChange={(e) =>
                        updatePecaField("metricasPeca", {
                          ...mp,
                          curtidas: Math.max(0, +e.target.value || 0),
                        })
                      }
                    />
                  </div>
                </div>
                <div className="row">
                  <div className="field">
                    <label>Comentários</label>
                    <input
                      type="number"
                      min={0}
                      value={mp.comentarios || ""}
                      placeholder="0"
                      onChange={(e) =>
                        updatePecaField("metricasPeca", {
                          ...mp,
                          comentarios: Math.max(0, +e.target.value || 0),
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Salvamentos / Compartilhamentos</label>
                    <input
                      type="number"
                      min={0}
                      value={mp.salvamentos || ""}
                      placeholder="0"
                      onChange={(e) =>
                        updatePecaField("metricasPeca", {
                          ...mp,
                          salvamentos: Math.max(0, +e.target.value || 0),
                        })
                      }
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Link direto do post publicado</label>
                  <input
                    value={mp.linkPost || ""}
                    placeholder="https://instagram.com/p/..."
                    onChange={(e) =>
                      updatePecaField("metricasPeca", {
                        ...mp,
                        linkPost: e.target.value,
                      })
                    }
                  />
                </div>
              </section>
            ) : null}
          </div>

          {/* Barra lateral direita da Peça (Propriedades enxutas) */}
          <div className="pside">
            <section className="box">
              <h2>Propriedades</h2>
              <div className="field">
                <label>Frente</label>
                <select
                  value={p.frente}
                  onChange={(e) => updatePecaField("frente", e.target.value)}
                >
                  {CATS.map((c) => {
                    const fs = byCat(c);
                    if (!fs.length) return null;
                    return (
                      <optgroup key={c} label={c}>
                        {fs.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.nome}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </div>
              <div className="row">
                <div className="field">
                  <label>Formato</label>
                  <select
                    value={p.tipo}
                    onChange={(e) =>
                      updatePecaField("tipo", e.target.value as TipoPeca)
                    }
                  >
                    {TIPOS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Data</label>
                  <input
                    type="date"
                    value={p.data}
                    onChange={(e) => updatePecaField("data", e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label>Função no funil</label>
                <select
                  value={p.funcao}
                  onChange={(e) =>
                    updatePecaField("funcao", e.target.value as FuncaoFunil)
                  }
                >
                  <option value="">Sem função</option>
                  {FUNC.map(([k, , d]) => (
                    <option key={k} value={k}>
                      {k}: {d}
                    </option>
                  ))}
                </select>
              </div>
              <button
                className="btn danger sm"
                style={{ alignSelf: "flex-start", marginTop: 4 }}
                onClick={() => {
                  if (armedDeletePeca) {
                    const id = p.id;
                    setPecas((prev) => prev.filter((x) => x.id !== id));
                    delCloud("pecas", id);
                    showToast("Peça excluída.");
                    goBack();
                  } else {
                    setArmedDeletePeca(true);
                  }
                }}
              >
                {armedDeletePeca ? "Confirmar exclusão" : "Excluir peça"}
              </button>
            </section>

            <section className="box">
              <h2>
                Mais de {f.nome} <small>nesta semana</small>
              </h2>
              <div className="list">
                {others.length > 0 ? (
                  others.map((x) => renderLrow(x, false))
                ) : (
                  <div className="empty">
                    Nenhuma outra peça desta frente na semana.
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </>
    );
  };

  // ---------- Renderização Geral ----------
  const wd = weekDays();
  const wcount = (id: string) =>
    pecas.filter((p) => p.frente === id && p.data >= wd[0] && p.data <= wd[6])
      .length;
  const nvCount = novasIdeias.length;

  const activeFrente = view === "frente" && curFrenteId ? fr(curFrenteId) : null;
  const activePeca =
    view === "peca" && curPecaId
      ? pecas.find((p) => p.id === curPecaId) || null
      : null;

  const TITLES: Record<string, string> = {
    semana: "Calendário · Semana",
    mes: "Calendário · Mês",
    pipeline: "Fluxo · Pipeline",
    ideias: "Caixa de Ideias",
    temas: "Temas & Pautas",
    frentes: "Frentes & Canais",
    metricas: "Métricas & Desempenho",
    hoje: "Hoje · Lista do dia",
  };

  const backLabel = () =>
    !prevNav
      ? "Calendário"
      : prevNav.view === "frente" && prevNav.cur
      ? fr(prevNav.cur).nome
      : TITLES[prevNav.view] || "Calendário";

  const topBadgeLabel = activePeca
    ? fr(activePeca.frente).nome
    : activeFrente
    ? activeFrente.nome
    : TITLES[view] || "Calendário";

  const topBadgeColor = activePeca
    ? fr(activePeca.frente).cor
    : activeFrente
    ? activeFrente.cor
    : undefined;

  return (
    <div className="app-frame">
      {/* BARRA SUPERIOR FIXA */}
      <header className="topbar">
        <button
          type="button"
          className="top-brand"
          onClick={() => {
            setPrevNav(null);
            setView(homeMode);
            window.scrollTo(0, 0);
          }}
        >
          <span className="top-brand-title">
            Central de Conteúdo <span>· Lohan Akin</span>
          </span>
        </button>

        <span
          className="top-badge"
          style={
            topBadgeColor
              ? ({ "--c": topBadgeColor } as React.CSSProperties)
              : undefined
          }
        >
          {topBadgeLabel}
        </span>

        <div className="top-actions">
          <button
            type="button"
            className={`top-pill-btn${view === "hoje" ? " on" : ""}`}
            onClick={() => {
              setPrevNav(null);
              setView("hoje");
              window.scrollTo(0, 0);
            }}
            title="Abrir lista de stories para postar hoje"
          >
            <svg className="i" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9" />
              <path d="m8.5 12 2.5 2.5 4.5-5" />
            </svg>
            Hoje
          </button>

          <button
            type="button"
            className={`top-pill-btn${cmdOpen ? " on" : ""}`}
            onClick={() => setCmdOpen(!cmdOpen)}
            title="Conte o que rolou ou o que precisa planejar e a IA organiza peças, temas e ideias"
          >
            <svg className="i" viewBox="0 0 24 24">
              <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
              <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
            </svg>
            Pedir à IA
            <kbd>Ctrl K</kbd>
          </button>

          <div
            className={`saved${syncMode === "online" ? "" : " local"}`}
            title={statusMsg || undefined}
          >
            ✓ Salvo automaticamente
            <small>
              {syncMode === "online"
                ? "na nuvem · sincronizado"
                : syncMode === "local"
                ? "salvo no PC · local"
                : "carregando…"}
            </small>
          </div>

          <div className="top-icons">
            <button
              type="button"
              className="sicon"
              onClick={cycleTheme}
              title={`Tema: ${
                theme === "auto"
                  ? "automático"
                  : theme === "dark"
                  ? "escuro"
                  : "claro"
              } (clique para trocar)`}
              aria-label="Alternar tema"
            >
              <svg className="i" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="8" />
                <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
              </svg>
            </button>
            <button
              type="button"
              className="sicon"
              onClick={() => setSettingsOpen(true)}
              title="Configurações"
              aria-label="Configurações"
            >
              <svg className="i" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
            </button>
          </div>
          <div id="savemsg" className="sr-only">
            {statusMsg}
          </div>
        </div>
      </header>

      <div className="shell">
        {/* MENU LATERAL */}
        <aside className="side">
          <nav className="sgroup views" aria-label="Visões">
            <h2 className="side-sec">Planejar</h2>
            {(
              [
                {
                  id: "cal",
                  label: "Calendário",
                  current:
                    view === "semana" || view === "mes" || view === "pipeline",
                  go: () => setView(homeMode),
                  icon: (
                    <>
                      <rect x="3" y="5" width="18" height="16" rx="2" />
                      <path d="M3 10h18M8 3v4M16 3v4" />
                    </>
                  ),
                },
                {
                  id: "ideias",
                  label: "Caixa de ideias",
                  current: view === "ideias",
                  go: () => setView("ideias"),
                  badge: nvCount,
                  icon: (
                    <>
                      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
                      <path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z" />
                    </>
                  ),
                },
                {
                  id: "temas",
                  label: "Temas",
                  current: view === "temas",
                  go: () => setView("temas"),
                  icon: (
                    <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" />
                  ),
                },
                {
                  id: "metricas",
                  label: "Métricas",
                  current: view === "metricas",
                  go: () => setView("metricas"),
                  icon: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
                },
              ] as {
                id: string;
                label: string;
                current: boolean;
                go: () => void;
                badge?: number;
                icon: React.ReactNode;
              }[]
            ).map((it) => (
              <button
                key={it.id}
                className="sitem"
                aria-current={it.current}
                onClick={() => {
                  setPrevNav(null);
                  it.go();
                  window.scrollTo(0, 0);
                }}
              >
                <svg className="i" viewBox="0 0 24 24">
                  {it.icon}
                </svg>
                {it.label}
                {it.badge ? <span className="badge">{it.badge}</span> : null}
              </button>
            ))}
          </nav>

          <div className="fronts">
            {CATS.map((c) => {
              const fs = byCat(c);
              if (!fs.length) return null;
              return (
                <div key={c} className="sgroup">
                  <button
                    className="slabel"
                    onClick={() => toggleCatHidden(c)}
                    title={`Mostrar ou esconder ${c} nos calendários`}
                  >
                    {c === "Pessoal" ? "Frentes" : c}
                  </button>
                  {fs.map((f) => {
                    const isActiveFront =
                      view === "frente" && curFrenteId === f.id;
                    const wc = wcount(f.id);
                    return (
                      <div
                        key={f.id}
                        className={`frow${hidden.has(f.id) ? " off" : ""}`}
                        style={{ "--c": f.cor } as React.CSSProperties}
                      >
                        <button
                          className="sitem fitem"
                          aria-current={isActiveFront}
                          onClick={() => openFrentePage(f.id)}
                          title={`Abrir a página de ${f.nome}`}
                        >
                          <span className="dot" />
                          <span className="fmeta-wrap">
                            <span className="nm">{f.nome}</span>
                            {c === "Pessoal" || isActiveFront ? (
                              <small className="fsub-side">
                                {c}
                                {isActiveFront ? " · ativa" : ""}
                              </small>
                            ) : null}
                          </span>
                          <span className="ct">{wc || ""}</span>
                        </button>
                        <button
                          className="eye"
                          aria-pressed={!hidden.has(f.id)}
                          onClick={() => toggleHidden(f.id)}
                          title="Mostrar ou esconder nos calendários"
                        >
                          <svg className="i" viewBox="0 0 24 24">
                            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            <button
              type="button"
              className={`manage-fronts-btn${view === "frentes" ? " on" : ""}`}
              onClick={() => {
                setPrevNav(null);
                setView("frentes");
                window.scrollTo(0, 0);
              }}
            >
              + Gerenciar frentes
            </button>
          </div>
        </aside>

        {/* ÁREA PRINCIPAL */}
        <main className="main">
        {activePeca ? (
          <div className="mhead">
            <div>
              <button className="back" onClick={goBack}>
                ‹ Voltar para {backLabel()}
              </button>
              <h1 style={{ marginTop: 4 }}>
                {activePeca.titulo || "Peça sem título"}
              </h1>
              <div className="pmeta">
                <button
                  className="fchip"
                  style={
                    { "--c": fr(activePeca.frente).cor } as React.CSSProperties
                  }
                  onClick={() => openFrentePage(activePeca.frente)}
                >
                  <span className="av">{ini(fr(activePeca.frente))}</span>
                  {fr(activePeca.frente).nome}
                </button>
                <span>{activePeca.tipo}</span>
                <span>
                  {DIAS[(parse(activePeca.data).getDay() + 6) % 7]},{" "}
                  {parse(activePeca.data).getDate()} de{" "}
                  {MESES[parse(activePeca.data).getMonth()]}
                </span>
                {FC[activePeca.funcao] ? (
                  <span
                    className="fn"
                    style={
                      { "--fc": FC[activePeca.funcao] } as React.CSSProperties
                    }
                  >
                    {activePeca.funcao}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : activeFrente ? null : (
          <div className="mhead">
            <div>
              <div className="eyebrow">{TITLES[view]}</div>
              <h1>
                {view === "frentes"
                  ? "Suas frentes de conteúdo"
                  : view === "ideias"
                  ? "Ideias para aprovar"
                  : view === "metricas"
                  ? "Métricas e desempenho"
                  : view === "hoje"
                  ? "O que postar hoje"
                  : view === "temas"
                  ? "Temas de " + periodLabelWeek()
                  : periodLabel()}
              </h1>
            </div>
            <div className="ctrls">
              {view === "semana" || view === "mes" || view === "pipeline" ? (
                <div className="seg2" role="group" aria-label="Modo de visão">
                  <button
                    aria-current={view === "semana"}
                    onClick={() => {
                      setView("semana");
                      setHomeMode("semana");
                    }}
                  >
                    Semana
                  </button>
                  <button
                    aria-current={view === "mes"}
                    onClick={() => {
                      setView("mes");
                      setHomeMode("mes");
                    }}
                  >
                    Mês
                  </button>
                  <button
                    aria-current={view === "pipeline"}
                    onClick={() => {
                      setView("pipeline");
                      setHomeMode("pipeline");
                    }}
                  >
                    Pipeline
                  </button>
                </div>
              ) : null}
              {view === "semana" ||
              view === "mes" ||
              view === "pipeline" ||
              view === "temas" ? (
                <>
                  <button
                    className="btn icon"
                    onClick={() => navigatePeriod(-1)}
                    aria-label="Anterior"
                  >
                    <svg className="i" viewBox="0 0 24 24">
                      <path d="m15 18-6-6 6-6" />
                    </svg>
                  </button>
                  <button className="btn" onClick={() => navigatePeriod(0)}>
                    {view === "mes" ? "Mês atual" : "Esta semana"}
                  </button>
                  <button
                    className="btn icon"
                    onClick={() => navigatePeriod(1)}
                    aria-label="Próximo"
                  >
                    <svg className="i" viewBox="0 0 24 24">
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </button>
                </>
              ) : null}
              {view === "ideias" ? null : (
                <button
                  className="btn primary"
                  onClick={() =>
                    openNewPecaModal(
                      view === "semana" || view === "mes" || view === "pipeline"
                        ? cursor
                        : todayS
                    )
                  }
                >
                  <svg className="i" viewBox="0 0 24 24">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Nova peça
                </button>
              )}
            </div>
          </div>
        )}

        {/* PAINEL DE COMANDO LIVRE / DESPEJO DE ROTINA COM IA */}
        {cmdOpen ? (
          <section className="cmd-panel">
            <div className="dhead">
              <div>
                <h2 style={{ fontSize: 15 }}>
                  Pedir à IA{" "}
                  <small>
                    Conte o que rolou na semana ou o que precisa planejar. A IA
                    cria as peças, define os temas e abastece a caixa de ideias.
                  </small>
                </h2>
              </div>
              <div className="dact">
                {undoSnapshot ? (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={desfazerUltimoComando}
                  >
                    Desfazer última ação
                  </button>
                ) : null}
                {cmdHistory.length > 0 ? (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setCmdHistory([])}
                  >
                    Limpar conversa
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => setCmdOpen(false)}
                >
                  Fechar
                </button>
              </div>
            </div>

            {cmdHistory.length > 0 ? (
              <div className="cmd-log">
                {cmdHistory.map((item, idx) => (
                  <div key={idx} className={`cmd-msg ${item.role}`}>
                    <div style={{ whiteSpace: "pre-wrap" }}>{item.text}</div>
                    {item.badges && item.badges.length > 0 ? (
                      <div className="cmd-badges">
                        {item.badges.map((b, bi) => (
                          <span key={bi} className="cmd-badge">
                            {b}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="filter-pills">
                <span className="tag" style={{ marginRight: 4 }}>
                  Exemplos
                </span>
                {[
                  "Essa semana dei aula na Infinity, tive reunião do Conta que Soma e quero movimentar o LinkedIn e o Google Students. Defina os temas e agende as peças da semana.",
                  "Olhe minhas frentes sem post nesta semana e crie 1 peça para cada uma respeitando as metas e datas comemorativas.",
                  "Monte a programação de Stories e Reels da Netgool para esta semana e jogue 3 ideias extras na caixa.",
                ].map((ex, i) => (
                  <button
                    key={i}
                    type="button"
                    className="fpill"
                    onClick={() => setCmdInput(ex)}
                  >
                    “{ex.slice(0, 58)}…”
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={executarComandoLivreIA}
              style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
            >
              <textarea
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    executarComandoLivreIA();
                  }
                }}
                placeholder="Ex.: Essa semana aconteceu X e Y na minha rotina. Crie um post no LinkedIn na terça, um Reels no Google Students na quinta com roteiro pronto, defina o tema da semana e jogue 3 ideias na caixa… (Ctrl+Enter para enviar)"
                className="cmd-input"
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <button
                  type="button"
                  className={`mic-btn${cmdRecording ? " recording" : ""}`}
                  onClick={toggleMicDictation}
                  title="Falar pelo microfone (Ditado por voz em português)"
                >
                  {cmdRecording ? "Ouvindo… parar" : "Falar"}
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={Boolean(genBusy["cmd-ia"]) || !cmdInput.trim()}
                >
                  {genBusy["cmd-ia"]
                    ? "Organizando…"
                    : "Organizar na Central"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {activePeca
          ? renderPecaSingleView(activePeca)
          : activeFrente
          ? renderFrenteSingleView(activeFrente)
          : view === "semana"
          ? renderWeekView()
          : view === "mes"
          ? renderMonthView()
          : view === "pipeline"
          ? renderPipelineView()
          : view === "ideias"
          ? renderIdeiasView()
          : view === "temas"
          ? renderTemasView()
          : view === "metricas"
          ? renderMetricasView()
          : view === "hoje"
          ? (
            <ListaDoDia
              frentes={frentes}
              pecas={pecas}
              hoje={todayS}
              savePeca={savePeca}
              openPeca={openEditPeca}
              showToast={showToast}
            />
          )
          : renderFrentesView()}
      </main>

      {/* MODAL DE NOVA PEÇA / APROVAR IDEIA */}
      {modalState ? (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalState(null);
          }}
        >
          <form
            className="modal"
            style={
              { "--c": fr(modalState.peca.frente).cor } as React.CSSProperties
            }
            onSubmit={(e) => {
              e.preventDefault();
              const p = modalState.peca;
              if (!p.titulo.trim()) return;
              setCursor(p.data);
              savePeca(p);
              if (modalState.ideiaToApprove) {
                saveIdeia({
                  ...modalState.ideiaToApprove,
                  status: "aprovada",
                  peca: p.id,
                  aprovadaEm: new Date().toISOString(),
                });
                showToast("Ideia aprovada e agendada!");
              } else {
                showToast("Peça criada!");
              }
              setModalState(null);
            }}
          >
            <h2>
              {modalState.ideiaToApprove
                ? "Aprovar ideia"
                : modalState.isNew
                ? "Nova peça"
                : "Editar peça"}
            </h2>
            <div className="field">
              <label>Título</label>
              <input
                required
                autoFocus
                value={modalState.peca.titulo}
                onChange={(e) =>
                  setModalState({
                    ...modalState,
                    peca: { ...modalState.peca, titulo: e.target.value },
                  })
                }
                placeholder="Ex.: Carrossel sobre..."
              />
            </div>
            <div className="row">
              <div className="field">
                <label>Frente</label>
                <select
                  value={modalState.peca.frente}
                  onChange={(e) =>
                    setModalState({
                      ...modalState,
                      peca: { ...modalState.peca, frente: e.target.value },
                    })
                  }
                >
                  {CATS.map((c) => {
                    const fs = byCat(c);
                    if (!fs.length) return null;
                    return (
                      <optgroup key={c} label={c}>
                        {fs.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.nome}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </div>
              <div className="field">
                <label>Formato</label>
                <select
                  value={modalState.peca.tipo}
                  onChange={(e) =>
                    setModalState({
                      ...modalState,
                      peca: {
                        ...modalState.peca,
                        tipo: e.target.value as TipoPeca,
                      },
                    })
                  }
                >
                  {TIPOS.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Data de postagem</label>
                <input
                  type="date"
                  required
                  value={modalState.peca.data}
                  onChange={(e) =>
                    setModalState({
                      ...modalState,
                      peca: { ...modalState.peca, data: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Status inicial</label>
                <select
                  value={modalState.peca.status}
                  onChange={(e) =>
                    setModalState({
                      ...modalState,
                      peca: {
                        ...modalState.peca,
                        status: e.target.value as StatusPeca,
                      },
                    })
                  }
                >
                  {STATUS.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label>Função no funil</label>
              <select
                value={modalState.peca.funcao}
                onChange={(e) =>
                  setModalState({
                    ...modalState,
                    peca: {
                      ...modalState.peca,
                      funcao: e.target.value as FuncaoFunil,
                    },
                  })
                }
              >
                <option value="">Sem função</option>
                {FUNC.map(([k, , d]) => (
                  <option key={k} value={k}>
                    {k}: {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Ideia e notas</label>
              <textarea
                style={{ minHeight: 84 }}
                value={modalState.peca.notas}
                onChange={(e) =>
                  setModalState({
                    ...modalState,
                    peca: { ...modalState.peca, notas: e.target.value },
                  })
                }
              />
            </div>

            <div className="actions">
              <button
                type="button"
                className="btn"
                onClick={() => setModalState(null)}
              >
                Cancelar
              </button>
              <button className="btn primary" type="submit">
                {modalState.ideiaToApprove ? "Aprovar e criar peça" : "Salvar"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* MODAL DE CONFIGURAÇÕES, IA E BACKUP */}
      {settingsOpen ? (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="modal">
            <h2>Configurações da Central</h2>

            <div className="field">
              <label>Provedor de Inteligência Artificial</label>
              <select
                value={aiProvider}
                onChange={(e) => {
                  const v = e.target.value as "auto" | "gemini" | "claude";
                  setAiProvider(v);
                  localStorage.setItem("cc-ai-provider", v);
                }}
              >
                <option value="auto">
                  Automático (usa a chave que estiver preenchida)
                </option>
                <option value="gemini">Google Gemini</option>
                <option value="claude">Anthropic Claude</option>
              </select>
            </div>

            <div className="row">
              <div className="field">
                <label>Chave API Google Gemini</label>
                <input
                  type="password"
                  value={customGeminiKey}
                  onChange={(e) => {
                    setCustomGeminiKey(e.target.value);
                    localStorage.setItem("cc-gemini-key", e.target.value.trim());
                  }}
                  placeholder="AIzaSy..."
                />
              </div>
              <div className="field">
                <label>Modelo Gemini</label>
                <input
                  value={customGeminiModel}
                  onChange={(e) => {
                    setCustomGeminiModel(e.target.value);
                    localStorage.setItem(
                      "cc-gemini-model",
                      e.target.value.trim()
                    );
                  }}
                  placeholder="gemini-4-hydrogen"
                />
              </div>
            </div>

            <div className="row">
              <div className="field">
                <label>Chave API Anthropic Claude</label>
                <input
                  type="password"
                  value={customAnthropicKey}
                  onChange={(e) => {
                    setCustomAnthropicKey(e.target.value);
                    localStorage.setItem(
                      "cc-anthropic-key",
                      e.target.value.trim()
                    );
                  }}
                  placeholder="sk-ant-..."
                />
              </div>
              <div className="field">
                <label>Modelo Claude</label>
                <input
                  value={customAnthropicModel}
                  onChange={(e) => {
                    setCustomAnthropicModel(e.target.value);
                    localStorage.setItem(
                      "cc-anthropic-model",
                      e.target.value.trim()
                    );
                  }}
                  placeholder="claude-sonnet-4-5"
                />
              </div>
            </div>

            {(() => {
              const sf =
                frentes.find((x) => x.id === shareFrenteId) || frentes[0];
              if (!sf) return null;
              const ativo = Boolean(sf.compartilhamento);
              return (
                <div className="field">
                  <label>Player do time (só visualização)</label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <select
                      value={sf.id}
                      onChange={(e) => setShareFrenteId(e.target.value)}
                    >
                      {frentes.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.nome}
                        </option>
                      ))}
                    </select>
                    {ativo ? (
                      <>
                        <button
                          type="button"
                          className="btn primary"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(linkDoTime(sf));
                              showToast("Link do time copiado.");
                            } catch {
                              showToast(linkDoTime(sf));
                            }
                          }}
                        >
                          Copiar link
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => window.open(linkDoTime(sf), "_blank")}
                        >
                          Abrir
                        </button>
                        <button
                          type="button"
                          className="btn danger"
                          onClick={() => desativarLinkDoTime(sf)}
                        >
                          Desativar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => {
                          saveFrente({ ...sf, compartilhamento: novoCodigo() });
                          showToast(`Link do time criado para ${sf.nome}.`);
                        }}
                      >
                        Criar link do time
                      </button>
                    )}
                  </div>
                  <small style={{ color: "var(--muted)" }}>
                    {ativo
                      ? syncMode === "online"
                        ? "Quem tiver o link vê os stories de ontem até daqui a 13 dias. Nada pode ser editado por lá."
                        : "Você está no modo local: o link só abre neste computador. Depois de publicar na Vercel e entrar na nuvem, o link passa a funcionar para o time."
                      : "Cria um link só de visualização com os stories desta frente."}
                  </small>
                </div>
              );
            })()}

            <div className="field">
              <label>
                Importar / Exportar Dados (Arquivo .json/.html ou colar do Claude)
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn"
                  onClick={handleExportBackup}
                >
                  ⬇️ Exportar Backup (.json)
                </button>
                <label className="btn primary" style={{ cursor: "pointer" }}>
                  Importar arquivo (.json ou .html)
                  <input
                    type="file"
                    accept=".json,.html"
                    style={{ display: "none" }}
                    onChange={handleImportBackup}
                  />
                </label>
              </div>
              <textarea
                value={pasteJsonText}
                onChange={(e) => setPasteJsonText(e.target.value)}
                style={{ minHeight: 70, marginTop: 6, fontSize: 12 }}
                placeholder='Ou cole aqui o JSON exportado pelo Claude ({"frentes":[...],"pecas":[...],"ideias":[...],"temas":{...}})'
              />
              {pasteJsonText.trim() ? (
                <button
                  type="button"
                  className="btn primary sm"
                  style={{ alignSelf: "flex-start" }}
                  onClick={async () => {
                    try {
                      await applyImportedPayload(pasteJsonText);
                    } catch {
                      showToast("JSON inválido. Verifique o conteúdo colado.");
                    }
                  }}
                >
                  Importar JSON colado agora
                </button>
              ) : null}
            </div>

            {isFirebaseEnvConfigured ? (
              <div className="field">
                <label>Sincronização na Nuvem (Firebase)</label>
                {user ? (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      alignItems: "center",
                    }}
                  >
                    <span className="seg" style={{ flex: 1 }}>
                      Conectado como <b>{user.email}</b>
                    </span>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={pushAllLocalToCloud}
                    >
                      Enviar dados para nuvem
                    </button>
                    <button
                      type="button"
                      className="btn sm danger"
                      onClick={async () => {
                        const { auth } = getFirebaseServices();
                        if (auth) await signOut(auth);
                        showToast("Desconectado da nuvem.");
                      }}
                    >
                      Sair
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={handleGoogleLogin}
                  >
                    Conectar com Google
                  </button>
                )}
              </div>
            ) : null}

            <div className="actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => setSettingsOpen(false)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* LIGHTBOX */}
      {lightboxAnexo ? (
        <div
          className="overlay"
          onClick={() => setLightboxAnexo(null)}
          style={{ alignItems: "center" }}
        >
          <div
            className="modal"
            style={{ width: "min(820px, 95vw)", alignItems: "center" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                width: "100%",
                alignItems: "center",
              }}
            >
              <h2 style={{ fontSize: 15 }}>{lightboxAnexo.nome}</h2>
              <div style={{ display: "flex", gap: 8 }}>
                <a
                  href={lightboxAnexo.url}
                  download={lightboxAnexo.nome}
                  className="btn sm"
                >
                  Baixar
                </a>
                <button
                  className="btn sm"
                  onClick={() => setLightboxAnexo(null)}
                >
                  Fechar
                </button>
              </div>
            </div>
            <img
              src={lightboxAnexo.url}
              alt={lightboxAnexo.nome}
              style={{
                maxWidth: "100%",
                maxHeight: "75vh",
                borderRadius: 10,
                objectFit: "contain",
              }}
            />
          </div>
        </div>
      ) : null}

      {toastMsg ? (
        <div className="toast" role="status">
          {toastMsg}
        </div>
      ) : null}
      </div>
    </div>
  );
}
