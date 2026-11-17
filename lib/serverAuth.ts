import { NextRequest } from "next/server";

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

/**
 * Verifica o Firebase ID Token diretamente no servidor consultando o Identity Toolkit do Google.
 * Impede que chamadas não autenticadas usem as chaves GEMINI_API_KEY / ANTHROPIC_API_KEY do servidor.
 */
export async function verifyServerAuth(
  req: NextRequest
): Promise<{ ok: true; user: VerifiedFirebaseUser } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";

  const firebaseApiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";

  if (!firebaseApiKey) {
    // Se o Firebase não estiver configurado no servidor, só permite uso se estiver em ambiente de desenvolvimento local (localhost)
    const host = req.headers.get("host") || "";
    const isLocalhost =
      host.startsWith("localhost:") || host.startsWith("127.0.0.1:");
    if (isLocalhost) {
      return {
        ok: true,
        user: { uid: "local-dev", email: "local@localhost", emailVerified: true },
      };
    }
    return {
      ok: false,
      status: 401,
      error:
        "Autenticação Firebase não configurada no servidor. Configure NEXT_PUBLIC_FIREBASE_API_KEY para proteger as rotas de IA.",
    };
  }

  if (!idToken) {
    return {
      ok: false,
      status: 401,
      error: "Acesso negado: você precisa estar logado para usar a IA.",
    };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
        firebaseApiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        status: 401,
        error: "Sessão inválida ou expirada. Faça login novamente.",
      };
    }

    const data = await res.json();
    const u = data?.users?.[0];
    if (!u || !u.localId) {
      return {
        ok: false,
        status: 401,
        error: "Usuário não encontrado no Firebase Auth.",
      };
    }

    const allowedEmail = (
      process.env.ALLOWED_EMAIL ||
      process.env.NEXT_PUBLIC_ALLOWED_EMAIL ||
      ""
    )
      .trim()
      .toLowerCase();

    if (allowedEmail && String(u.email || "").toLowerCase() !== allowedEmail) {
      return {
        ok: false,
        status: 403,
        error: `O e-mail ${u.email} não tem permissão para usar esta Central.`,
      };
    }

    return {
      ok: true,
      user: {
        uid: u.localId,
        email: u.email || "",
        emailVerified: Boolean(u.emailVerified),
      },
    };
  } catch (err) {
    console.error("Erro ao verificar token Firebase no servidor:", err);
    return {
      ok: false,
      status: 500,
      error: "Erro ao validar autenticação no servidor.",
    };
  }
}
