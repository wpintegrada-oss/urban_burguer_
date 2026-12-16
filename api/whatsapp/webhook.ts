import { createHmac, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleWhatsAppMessage, type IncomingMessage } from "../_lib/whatsappBot";
import { maskPhone } from "../_lib/whatsappApi";

/**
 * Webhook da Meta Cloud API oficial do WhatsApp (MVP atendimento + link).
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

// Corpo bruto para validar a assinatura HMAC da Meta.
export const config = { api: { bodyParser: false } };

async function rawBody(req: VercelRequest): Promise<string> {
  const body = (req as { body?: unknown }).body;
  if (typeof body === "string") return body;
  if (body && typeof body === "object") {
    // Fallback se a plataforma já tiver convertido o JSON: re-serializa.
    // A assinatura pode não bater em casos raros de escape unicode; o
    // caminho principal é o corpo bruto com bodyParser desligado acima.
    return JSON.stringify(body);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function validSignature(raw: string, header: string | undefined): boolean {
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
          // statuses (entregue/lido) são ignorados de propósito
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Verificação do webhook na Meta (GET com hub.challenge).
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    const expected = process.env.WHATSAPP_VERIFY_TOKEN;
    if (mode === "subscribe" && expected && token === expected && challenge) {
      return res.status(200).send(Array.isArray(challenge) ? challenge[0] : challenge);
    }
    return res.status(403).json({ error: "Verificação recusada" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Método não permitido" });
  }

  try {
    const raw = await rawBody(req);
    const signature = req.headers["x-hub-signature-256"];
    if (!validSignature(raw, Array.isArray(signature) ? signature[0] : signature)) {
      console.warn("WhatsApp webhook: assinatura inválida, evento recusado.");
      return res.status(403).json({ error: "Assinatura inválida" });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return res.status(400).json({ error: "JSON inválido" });
    }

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
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error(
      "WhatsApp webhook erro:",
      err instanceof Error ? err.message : "erro desconhecido",
    );
    // 200 mesmo em erro interno evita retry em massa da Meta; a
    // idempotência protege contra duplicidade quando houver retry.
    return res.status(200).json({ ok: true });
  }
}
