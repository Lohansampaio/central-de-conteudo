"use client";

import React from "react";
import { Peca, MidiaStory, TipoSticker } from "@/lib/types";
import { STICKERS, horarioDe } from "@/lib/stories";

/** Campos de postagem de um Story: horário, mídia, sticker e observação. */
export default function StoryFields({
  p,
  onChange,
}: {
  p: Peca;
  onChange: (next: Peca) => void;
}) {
  const sticker = p.sticker || { tipo: "nenhum" as TipoSticker, texto: "" };
  const placeholder: Record<TipoSticker, string> = {
    nenhum: "",
    enquete: "Pergunta\nOpção 1\nOpção 2",
    caixinha: "Pergunta da caixinha",
    quiz: "Pergunta\nOpção certa\nOpção 2\nOpção 3",
    link: "https://wa.me/55...",
    contagem: "Nome da contagem e data",
    outro: "Texto do sticker",
  };

  return (
    <section className="box story-fields">
      <h2>
        📱 Postagem do story <small>aparece na sua lista do dia e no player do time</small>
      </h2>
      <div className="row">
        <div className="field">
          <label>Horário</label>
          <input
            type="time"
            value={horarioDe(p)}
            onChange={(e) => onChange({ ...p, horario: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Mídia</label>
          <select
            value={p.midia || ""}
            onChange={(e) =>
              onChange({ ...p, midia: (e.target.value || undefined) as MidiaStory | undefined })
            }
          >
            <option value="">Definir…</option>
            <option value="gravacao">Gravação (vídeo)</option>
            <option value="arte">Arte (imagem)</option>
          </select>
        </div>
        <div className="field">
          <label>Sticker</label>
          <select
            value={sticker.tipo}
            onChange={(e) =>
              onChange({ ...p, sticker: { ...sticker, tipo: e.target.value as TipoSticker } })
            }
          >
            {STICKERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      {sticker.tipo !== "nenhum" ? (
        <div className="field">
          <label>Texto do sticker (copiado na hora de postar)</label>
          <textarea
            rows={3}
            value={sticker.texto || ""}
            placeholder={placeholder[sticker.tipo]}
            onChange={(e) => onChange({ ...p, sticker: { ...sticker, texto: e.target.value } })}
          />
        </div>
      ) : null}
      <div className="field">
        <label>Observação para quem posta</label>
        <input
          value={p.obs || ""}
          placeholder="Ex.: confirmar preço com o comercial antes de postar"
          onChange={(e) => onChange({ ...p, obs: e.target.value })}
        />
      </div>
      <p className="hint">
        A fala ou o texto da tela fica no campo <b>Roteiro</b>. O arquivo vai na aba <b>Arte &amp; Anexos</b>.
        Vídeos acima de 8 MB: anexe o link do Google Drive.
      </p>
    </section>
  );
}
