"use client";

import React, { useEffect, useMemo, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { getFirebaseServices } from "@/lib/firebase";
import { CompartilhamentoDoc, StoryPublico, montarCompartilhamento, stickerLabel } from "@/lib/stories";
import { Frente, Peca } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const SEM = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const parse = (s: string) => {
  const [a, b, c] = s.split("-").map(Number);
  return new Date(a, b - 1, c);
};

/** Player do time: só visualização, no formato dos stories do Instagram. */
export default function PlayerDoTime() {
  const [dados, setDados] = useState<CompartilhamentoDoc | null>(null);
  const [erro, setErro] = useState("");
  const [dia, setDia] = useState(fmt(new Date()));
  const [aberto, setAberto] = useState<number | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const codigo = q.get("k") || "";
    const frenteLocal = q.get("f") || "";
    const { db } = getFirebaseServices();

    if (codigo && db) {
      return onSnapshot(
        doc(db, "compartilhados", codigo),
        (snap) => {
          if (!snap.exists()) setErro("Este link não está mais ativo. Peça um novo para quem planeja os stories.");
          else setDados(snap.data() as CompartilhamentoDoc);
        },
        () => setErro("Não foi possível abrir este link.")
      );
    }

    if (frenteLocal) {
      // Modo local (no PC): lê o banco em disco, útil para testar antes de publicar
      const carregar = () =>
        fetch("/api/local-db")
          .then((r) => r.json())
          .then((res) => {
            const f = (res?.data?.frentes as Frente[] | undefined)?.find((x) => x.id === frenteLocal);
            if (!f) return setErro("Frente não encontrada.");
            setDados(montarCompartilhamento("local", f, res.data.pecas as Peca[]));
          })
          .catch(() => setErro("Não foi possível ler a Central neste computador."));
      carregar();
      const t = setInterval(carregar, 15000);
      return () => clearInterval(t);
    }

    setErro("Link incompleto. Abra o link que recebeu de quem planeja os stories.");
  }, []);

  const dias = useMemo(() => Object.keys(dados?.dias || {}).sort(), [dados]);
  const stories: StoryPublico[] = dados?.dias?.[dia] || [];

  useEffect(() => {
    if (dados && dias.length && !dados.dias[dia]) {
      const hoje = fmt(new Date());
      setDia(dias.find((d) => d >= hoje) || dias[dias.length - 1]);
    }
  }, [dados, dias, dia]);

  if (erro) return <div className="tp-wrap"><p className="tp-msg">{erro}</p></div>;
  if (!dados) return <div className="tp-wrap"><p className="tp-msg">Carregando…</p></div>;

  const postados = stories.filter((s) => s.postado).length;

  return (
    <div className="tp-wrap" style={{ "--c": dados.cor } as React.CSSProperties}>
      <header className="tp-head">
        <div className="tp-avatar">{dados.frenteNome.slice(0, 1)}</div>
        <div>
          <b>{dados.frenteNome}</b>
          <small>{dados.perfil} · stories planejados</small>
        </div>
      </header>

      <nav className="tp-dias" aria-label="Dias">
        {dias.map((d) => {
          const x = parse(d);
          return (
            <button key={d} aria-current={d === dia} onClick={() => setDia(d)}>
              <small>{SEM[x.getDay()]}</small>
              <b>{x.getDate()}</b>
              <i>{dados.dias[d].length}</i>
            </button>
          );
        })}
      </nav>

      <div className="tp-resumo">
        {stories.length} stories · {postados} postados
        {stories.length ? <button className="tp-play" onClick={() => setAberto(0)}>▶ Assistir sequência</button> : null}
      </div>

      <ol className="tp-grade">
        {stories.map((s, i) => (
          <li key={s.id} className={s.postado ? "ok" : ""} onClick={() => setAberto(i)}>
            <Midia s={s} mini />
            <div className="tp-info">
              <span>{s.horario || "--:--"}</span>
              {s.postado ? <span className="tp-ok">Postado</span> : null}
            </div>
            <p>{s.titulo}</p>
          </li>
        ))}
      </ol>
      {!stories.length ? <p className="tp-msg">Nenhum story planejado para este dia.</p> : null}

      {aberto !== null && stories[aberto] ? (
        <Viewer
          stories={stories}
          i={aberto}
          setI={setAberto}
          nome={dados.frenteNome}
        />
      ) : null}

      <footer className="tp-foot">Atualizado {new Date(dados.atualizadoEm).toLocaleString("pt-BR")}</footer>
    </div>
  );
}

function Midia({ s, mini }: { s: StoryPublico; mini?: boolean }) {
  if (s.midiaUrl && s.midiaTipo === "imagem") return <img className="tp-midia" src={s.midiaUrl} alt="" />;
  if (s.midiaUrl && s.midiaTipo === "video")
    return <video className="tp-midia" src={s.midiaUrl} muted={mini} autoPlay={!mini} playsInline loop={mini} controls={!mini} />;
  return (
    <div className="tp-midia tp-texto">
      <span>{s.midia === "arte" ? "Arte" : s.midia === "gravacao" ? "Gravação" : "Story"}</span>
      {!mini && s.fala ? <p>{s.fala}</p> : null}
      {s.midiaUrl && s.midiaTipo === "link" && !mini ? (
        <a href={s.midiaUrl} target="_blank" rel="noreferrer">Abrir arquivo</a>
      ) : null}
    </div>
  );
}

function Viewer({ stories, i, setI, nome }: { stories: StoryPublico[]; i: number; setI: (n: number | null) => void; nome: string }) {
  const s = stories[i];
  const ir = (n: number) => (n < 0 || n >= stories.length ? setI(null) : setI(n));
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") ir(i + 1);
      if (e.key === "ArrowLeft") ir(i - 1);
      if (e.key === "Escape") setI(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  return (
    <div className="tp-viewer" onClick={() => setI(null)}>
      <div className="tp-phone" onClick={(e) => e.stopPropagation()}>
        <div className="tp-barras">
          {stories.map((x, n) => (
            <span key={x.id} className={n <= i ? "on" : ""} />
          ))}
        </div>
        <div className="tp-topo">
          <b>{nome}</b> <small>{s.horario || ""}</small>
          <button onClick={() => setI(null)} aria-label="Fechar">✕</button>
        </div>
        <Midia s={s} />
        {s.sticker ? (
          <div className="tp-sticker">
            <small>{stickerLabel(s.sticker.tipo)}</small>
            {(s.sticker.texto || "").split("\n").map((l, n) => (
              <div key={n} className={n === 0 ? "q" : "op"}>{l}</div>
            ))}
          </div>
        ) : null}
        <button className="tp-tap esq" onClick={() => ir(i - 1)} aria-label="Anterior" />
        <button className="tp-tap dir" onClick={() => ir(i + 1)} aria-label="Próximo" />
        <div className="tp-legenda">
          <b>{s.titulo}</b>
          {s.obs ? <small>⚠️ {s.obs}</small> : null}
        </div>
      </div>
    </div>
  );
}
