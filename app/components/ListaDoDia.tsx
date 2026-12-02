"use client";

import React, { useMemo, useState } from "react";
import { Frente, Peca } from "@/lib/types";
import { byHorario, horarioDe, stickerLabel, tituloDe } from "@/lib/stories";

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [a, b, c] = s.split("-").map(Number);
  return new Date(a, b - 1, c);
};
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Lista do dia: o que postar hoje, em ordem, com baixar, copiar sticker e marcar Postado. */
export default function ListaDoDia({
  frentes,
  pecas,
  hoje,
  savePeca,
  openPeca,
  showToast,
}: {
  frentes: Frente[];
  pecas: Peca[];
  hoje: string;
  savePeca: (p: Peca) => void;
  openPeca: (p: Peca) => void;
  showToast: (msg: string) => void;
}) {
  const comStories = frentes.filter((f) => (f.metaStoriesDia || 0) > 0 || pecas.some((p) => p.frente === f.id && p.tipo === "Story"));
  const padrao = comStories.find((f) => f.id === "netgool")?.id || comStories[0]?.id || "todas";
  const [frenteId, setFrenteId] = useState<string>(padrao);
  const [dia, setDia] = useState<string>(hoje);

  const lista = useMemo(
    () =>
      pecas
        .filter((p) => p.tipo === "Story" && p.data === dia && (frenteId === "todas" || p.frente === frenteId))
        .sort(byHorario),
    [pecas, dia, frenteId]
  );

  const postados = lista.filter((p) => p.status === "Postado").length;
  const meta = frenteId === "todas" ? lista.length : frentes.find((f) => f.id === frenteId)?.metaStoriesDia || lista.length;
  const total = Math.max(meta, lista.length);
  const d = parse(dia);
  const nomeFrente = (id: string) => frentes.find((f) => f.id === id)?.nome || id;

  const mudarDia = (n: number) => {
    const x = parse(dia);
    x.setDate(x.getDate() + n);
    setDia(fmt(x));
  };

  const copiar = async (txt: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      showToast(msg);
    } catch {
      showToast("Não consegui copiar. Selecione o texto e copie manualmente.");
    }
  };

  const alternarPostado = (p: Peca) => {
    const vaiPostar = p.status !== "Postado";
    savePeca({
      ...p,
      status: vaiPostar ? "Postado" : "Agendado",
      postadoEm: vaiPostar ? new Date().toISOString() : undefined,
    });
    showToast(vaiPostar ? `Postado: ${p.titulo}` : `Desmarcado: ${p.titulo}`);
  };

  return (
    <div className="hoje">
      <div className="hoje-top">
        <div className="hoje-nav">
          <button className="btn icon" onClick={() => mudarDia(-1)} aria-label="Dia anterior">‹</button>
          <div>
            <b>
              {dia === hoje ? "Hoje · " : ""}
              {SEMANA[d.getDay()]}, {d.getDate()} {MESES[d.getMonth()]}
            </b>
            <small>
              {postados} de {total} postados
            </small>
          </div>
          <button className="btn icon" onClick={() => mudarDia(1)} aria-label="Próximo dia">›</button>
          {dia !== hoje ? (
            <button className="btn" onClick={() => setDia(hoje)}>Voltar para hoje</button>
          ) : null}
        </div>
        <select value={frenteId} onChange={(e) => setFrenteId(e.target.value)} aria-label="Frente">
          {comStories.map((f) => (
            <option key={f.id} value={f.id}>{f.nome}</option>
          ))}
          <option value="todas">Todas as frentes</option>
        </select>
      </div>

      <div className="hoje-bar" aria-hidden>
        <span style={{ width: total ? `${(postados / total) * 100}%` : "0%" }} />
      </div>

      {lista.length === 0 ? (
        <div className="hoje-vazio">
          Nenhum story planejado para este dia.
          {total > 0 ? ` A meta é ${total}.` : ""} Crie pelo calendário ou rode o fluxo do n8n.
        </div>
      ) : (
        <ol className="hoje-lista">
          {lista.map((p) => {
            const arquivo = (p.anexos || []).find((a) => a.tipo === "video" || a.tipo === "imagem");
            const link = (p.anexos || []).find((a) => a.tipo === "link");
            const feito = p.status === "Postado";
            const falta = !arquivo && !link;
            return (
              <li key={p.id} className={`hoje-card${feito ? " feito" : ""}`}>
                <div className="hoje-hora">{horarioDe(p) || "--:--"}</div>
                <div className="hoje-corpo">
                  <div className="hoje-titulo">
                    <button className="linklike" onClick={() => openPeca(p)} title="Abrir a peça">
                      {tituloDe(p)}
                    </button>
                    {frenteId === "todas" ? <span className="tag">{nomeFrente(p.frente)}</span> : null}
                    {p.midia ? <span className="tag">{p.midia === "gravacao" ? "Gravação" : "Arte"}</span> : null}
                    {falta && !feito ? (
                      <span className="tag alerta">{p.midia === "arte" ? "Falta a arte" : "Falta gravar"}</span>
                    ) : null}
                  </div>
                  {p.roteiro ? <p className="hoje-fala">{p.roteiro}</p> : null}
                  {p.sticker && p.sticker.tipo !== "nenhum" ? (
                    <div className="hoje-sticker">
                      <span>
                        <b>{stickerLabel(p.sticker.tipo)}:</b> {p.sticker.texto || "—"}
                      </span>
                      {p.sticker.texto ? (
                        <button className="btn" onClick={() => copiar(p.sticker!.texto!, "Sticker copiado.")}>
                          Copiar
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {p.obs ? <div className="hoje-obs">⚠️ {p.obs}</div> : null}
                </div>
                <div className="hoje-acoes">
                  {arquivo ? (
                    <a className="btn" href={arquivo.url} download={arquivo.nome || `story-${horarioDe(p) || p.id}`}>
                      Baixar
                    </a>
                  ) : link ? (
                    <a className="btn" href={link.url} target="_blank" rel="noreferrer">
                      Abrir arquivo
                    </a>
                  ) : (
                    <button className="btn" onClick={() => openPeca(p)}>Enviar arquivo</button>
                  )}
                  <button className={`btn${feito ? "" : " primary"}`} onClick={() => alternarPostado(p)}>
                    {feito ? "✓ Postado" : "Marcar postado"}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
