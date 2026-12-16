import { createHmac, timingSafeEqual } from "node:crypto";
import { handleWhatsAppMessage, type IncomingMessage } from "../_lib/whatsappBot";
import { maskPhone, phoneLast4 } from "../_lib/whatsappApi";

/**
 * Webhook da Meta Cloud API oficial do WhatsApp (MVP atendimento + link).
 *
 * Web Handler da Vercel (GET/POST com Request/Response da Web API):
 * `await request.text()` entrega o corpo bruto exato recebido, que é o
 * que a Meta assinou em X-Hub-Signature-256. O handler anterior
 * (VercelRequest + `export const config = { api: { bodyParser: false } }`,
 * padrão do Next num projeto Vite) dependia de o @vercel/node não parsear
 * o JSON; quando ele parseava, o fallback JSON.stringify(req.body)
 * re-serializava bytes diferentes dos assinados e o HMAC nunca batia
 * (403 "assinatura inválida" no Teste da Meta, 16/12/2026).
 *
 * Variáveis de ambiente na Vercel (nomes apenas; valores nunca no código):
 * - WHATSAPP_VERIFY_TOKEN    token que o Welson cria e cola também na Meta
 * - WHATSAPP_APP_SECRET      segredo do app Meta (valida X-Hub-Signature-256)
 * - WHATSAPP_ACCESS_TOKEN    token de envio (usado em whatsappApi.ts)
 * - WHATSAPP_PHONE_NUMBER_ID id do número na WABA
 *
 * Sem essas variáveis, o webhook responde sem quebrar o site e nenhuma
 * mensagem é enviada. Código no repo NÃO ativa a automação sozinho:
 * só funciona depois de configurar Meta + variáveis na Vercel.
 */

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function validSignature(raw: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return true; // sem segredo configurado, não bloqueia (ativação pendente)
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  const given = header.slice("sha256=".length);
  if (given.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}

interface MetaMessage {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: {
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
}

function extractMessages(payload: unknown): IncomingMessage[] {
  const out: IncomingMessage[] = [];
  const root = payload as {
    entry?: {
      changes?: {
        field?: string;
        value?: {
          metadata?: { phone_number_id?: string; display_phone_number?: string };
          contacts?: { wa_id?: string; profile?: { name?: string } }[];
          messages?: MetaMessage[];
          // statuses são logados à parte (logDeliveryStatuses), sem responder
        };
      }[];
    }[];
  };
  const expectedPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== "messages") continue;
      const value = change.value;
      if (!value?.messages?.length) continue;
      if (
        expectedPhoneId &&
        value.metadata?.phone_number_id &&
        value.metadata.phone_number_id !== expectedPhoneId
      ) {
        continue; // evento de outro número/WABA
      }
      const names = new Map(
        (value.contacts ?? []).map((c) => [c.wa_id ?? "", c.profile?.name ?? ""]),
      );
      const ownNumber = (value.metadata?.display_phone_number ?? "").replace(/\D/g, "");
      for (const m of value.messages) {
        if (!m.id || !m.from) continue;
        if (ownNumber && m.from.replace(/\D/g, "") === ownNumber) continue; // mensagem própria
        const text =
          m.text?.body ??
          m.interactive?.button_reply?.title ??
          m.interactive?.list_reply?.title ??
          m.button?.text ??
          m.button?.payload ??
          "";
        out.push({
          id: m.id,
          from: m.from,
          type: m.type ?? "unknown",
          text,
          profileName: names.get(m.from) ?? "",
        });
      }
    }
  }
  return out;
}

interface MetaStatus {
  id?: string;
  status?: string;
  recipient_id?: string;
  errors?: { code?: number | string; title?: string; message?: string }[];
}

/**
 * Log seguro dos eventos `statuses` (sent/delivered/read/failed).
 * Só diagnóstico de entrega: não responde, não guarda conversa e nunca
 * loga telefone completo, id inteiro, token ou payload. Recipient só
 * nos 4 últimos dígitos; erro só code/title/message truncados, com
 * sequências longas de dígitos mascaradas.
 */
function logDeliveryStatuses(payload: unknown): void {
  const root = payload as {
    entry?: {
      changes?: {
        field?: string;
        value?: {
          metadata?: { phone_number_id?: string };
          statuses?: MetaStatus[];
        };
      }[];
    }[];
  };
  const expectedPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== "messages") continue;
      const value = change.value;
      if (!value?.statuses?.length) continue;
      if (
        expectedPhoneId &&
        value.metadata?.phone_number_id &&
        value.metadata.phone_number_id !== expectedPhoneId
      ) {
        continue; // evento de outro número/WABA
      }
      for (const s of value.statuses) {
        const parts: string[] = [];
        if (typeof s.status === "string" && s.status) {
          parts.push(`status=${s.status.slice(0, 40)}`);
        }
        if (typeof s.recipient_id === "string" && s.recipient_id) {
          parts.push(`recipient=${phoneLast4(s.recipient_id)}`);
        }
        if (typeof s.id === "string" && s.id.length > 12) {
          parts.push(`id=${s.id.slice(0, 6)}***${s.id.slice(-6)}`);
        }
        for (const e of (s.errors ?? []).slice(0, 3)) {
          if (typeof e.code === "number" || typeof e.code === "string") {
            parts.push(`error_code=${String(e.code).slice(0, 20)}`);
          }
          if (typeof e.title === "string" && e.title) {
            const safeTitle = e.title
              .replace(/\d{8,}/g, "***")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 120);
            if (safeTitle) parts.push(`error_title="${safeTitle}"`);
          }
          if (typeof e.message === "string" && e.message) {
            const safeMessage = e.message
              .replace(/\d{8,}/g, "***")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 200);
            if (safeMessage) parts.push(`error_message="${safeMessage}"`);
          }
        }
        if (parts.length) {
          console.info(`WhatsApp status entrega: ${parts.join(", ")}`);
        }
      }
    }
  }
}

// Verificação do webhook na Meta (GET com hub.challenge).
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (mode === "subscribe" && expected && token === expected && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
  }
  return json({ error: "Verificação recusada" }, 403);
}

export async function POST(request: Request): Promise<Response> {
  try {
    // Corpo bruto exato, antes de qualquer parse: é sobre estes bytes
    // que a Meta calculou o X-Hub-Signature-256.
    const raw = await request.text();
    if (!validSignature(raw, request.headers.get("x-hub-signature-256"))) {
      console.warn("WhatsApp webhook: assinatura inválida, evento recusado.");
      return json({ error: "Assinatura inválida" }, 403);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "JSON inválido" }, 400);
    }

    // Status de entrega primeiro (só log): é o rastro de sent/delivered/
    // read/failed das respostas que a Graph API aceitou.
    logDeliveryStatuses(payload);
    const messages = extractMessages(payload);
    // Processa antes de responder: função serverless pode congelar após o
    // 200. O volume do MVP é baixo e cada mensagem é idempotente.
    for (const msg of messages) {
      try {
        await handleWhatsAppMessage(msg);
      } catch (err) {
        console.error(
          `WhatsApp bot erro para ${maskPhone(msg.from)}:`,
          err instanceof Error ? err.message : "erro desconhecido",
        );
      }
    }
    return json({ ok: true }, 200);
  } catch (err) {
    console.error(
      "WhatsApp webhook erro:",
      err instanceof Error ? err.message : "erro desconhecido",
    );
    // 200 mesmo em erro interno evita retry em massa da Meta; a
    // idempotência protege contra duplicidade quando houver retry.
    return json({ ok: true }, 200);
  }
}
