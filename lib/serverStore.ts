import fs from "fs/promises";
import path from "path";
import type { Frente, Peca, TemaPeriodo } from "@/lib/types";

/**
 * Acesso do servidor aos dados da Central, para automações (n8n).
 * - Nuvem: quando FIREBASE_SERVICE_ACCOUNT e CENTRAL_OWNER_UID estão configurados (Vercel).
 * - Local: arquivo data/central-db.json (no seu PC).
 */
export interface Store {
  modo: "nuvem" | "local";
  frente(id: string): Promise<Frente | null>;
  temas(): Promise<Record<string, TemaPeriodo>>;
  pecas(frente: string, de: string, ate: string): Promise<Peca[]>;
  substituir(frente: string, datas: string[], novas: Peca[]): Promise<number>;
}

const DB_FILE = path.join(process.cwd(), "data", "central-db.json");

/** Só substitui stories do n8n que ninguém mexeu: ainda em "Ideia" e sem arquivo. */
const intocado = (p: Pick<Peca, "origem" | "status" | "anexos">) =>
  p.origem === "n8n" && (p.status || "Ideia") === "Ideia" && !(p.anexos && p.anexos.length);

export function nuvemConfigurada() {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT && process.env.CENTRAL_OWNER_UID);
}

export async function abrirStore(): Promise<Store> {
  if (nuvemConfigurada()) return storeNuvem();
  return storeLocal();
}

function storeLocal(): Store {
  type Db = { frentes: Frente[]; pecas: Peca[]; ideias: unknown[]; temas: Record<string, TemaPeriodo>; atualizadoEm?: string };
  const ler = async (): Promise<Db> => JSON.parse(await fs.readFile(DB_FILE, "utf-8"));
  return {
    modo: "local",
    async frente(id) {
      return (await ler()).frentes.find((f) => f.id === id) || null;
    },
    async temas() {
      return (await ler()).temas || {};
    },
    async pecas(frente, de, ate) {
      return (await ler()).pecas.filter((p) => p.frente === frente && p.data >= de && p.data <= ate);
    },
    async substituir(frente, datas, novas) {
      const db = await ler();
      const antes = db.pecas.length;
      db.pecas = db.pecas.filter((p) => !(p.frente === frente && datas.includes(p.data) && intocado(p)));
      const removidas = antes - db.pecas.length;
      db.pecas.push(...novas);
      db.atualizadoEm = new Date().toISOString();
      await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
      return removidas;
    },
  };
}

async function storeNuvem(): Promise<Store> {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  if (!getApps().length) {
    initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT as string)) });
  }
  const uid = process.env.CENTRAL_OWNER_UID as string;
  const fs_ = getFirestore();
  const user = fs_.collection("users").doc(uid);

  return {
    modo: "nuvem",
    async frente(id) {
      const s = await user.collection("frentes").doc(id).get();
      return s.exists ? ({ id: s.id, ...s.data() } as Frente) : null;
    },
    async temas() {
      const s = await user.collection("temas").get();
      const map: Record<string, TemaPeriodo> = {};
      s.forEach((d) => (map[d.id] = { id: d.id, ...(d.data() as Omit<TemaPeriodo, "id">) }));
      return map;
    },
    async pecas(frente, de, ate) {
      const s = await user.collection("pecas").where("frente", "==", frente).get();
      return s.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Peca, "id">) }))
        .filter((p) => p.data >= de && p.data <= ate);
    },
    async substituir(frente, datas, novas) {
      const s = await user.collection("pecas").where("frente", "==", frente).where("origem", "==", "n8n").get();
      const batch = fs_.batch();
      let removidas = 0;
      s.docs.forEach((d) => {
        const p = d.data() as Peca;
        if (datas.includes(String(p.data)) && intocado(p)) {
          batch.delete(d.ref);
          removidas++;
        }
      });
      for (const p of novas) {
        const { id, ...rest } = p;
        batch.set(user.collection("pecas").doc(id), { ...rest, uid, criadoEm: new Date().toISOString() });
      }
      await batch.commit();
      return removidas;
    },
  };
}
