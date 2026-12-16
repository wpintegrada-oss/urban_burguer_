import { getDb } from "./db";
import { loadMenu } from "./menuStore";
import { maskPhone, sendWhatsAppText } from "./whatsappApi";
import { storeStatus } from "../../shared/hours";
import { brl, effectivePrice, isPromoActive } from "../../shared/pricing";
import type { OrderStatus } from "../../shared/types";

/**
 * MVP da automação de WhatsApp do Urban Burguer: atendimento + link.
 * Sem n8n, sem pedido completo no chat, sem disparo de marketing.
 * Só responde quem chamou (janela de atendimento aberta pelo cliente).
 *
 * Estado em `whatsapp_sessions` (telefone, etapa, handoff, opt-out,
 * janela anti-abuso) e ids processados em `whatsapp_processed`
 * (idempotência contra retry da Meta, com expiração).
 * Não guardamos o texto das conversas.
 */

const SITE = "https://urbanburguer-sigma.vercel.app";
const HANDOFF_MS = 2 * 60 * 60 * 1000; // bot pausa 2h ao chamar atendente
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REPLIES = 30; // teto de respostas do bot por número/janela

type Stage = "menu" | "awaiting_order_code" | "handoff";

interface Session {
  _id: string; // telefone só dígitos (wa_id da Meta)
  stage: Stage;
  optOut: boolean;
  handoffUntil: string | null; // ISO
  windowStart: string; // ISO, janela anti-abuso
  windowCount: number;
  updatedAt: string; // ISO
}

export interface IncomingMessage {
  id: string;
  from: string; // wa_id
  type: string;
  text: string; // texto ou título/id de botão; "" se não suportado
  profileName: string;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const firstName = (profileName: string) => {
  const clean = profileName.replace(/[^\p{L}\s'-]/gu, "").trim().split(/\s+/)[0] ?? "";
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "";
};

const greeting = (name: string) => (name ? `Fala, ${name}!` : "Fala!");

const MENU_OPTIONS = [
  "1️⃣ Ver o cardápio",
  "2️⃣ Fazer um pedido",
  "3️⃣ Acompanhar meu pedido",
  "4️⃣ Taxa e entrega",
  "5️⃣ Promoções de hoje",
  "6️⃣ Falar com atendente",
].join("\n");

const STATUS_TEXT: Record<OrderStatus, string> = {
  recebido: "recebido ✅ já entrou na fila",
  preparando: "preparando 🔥 já está na chapa",
  saiu_entrega: "saiu para entrega 🛵 fica de olho",
  entregue: "entregue 😋 bom apetite!",
  cancelado: "cancelado — qualquer dúvida, chama a gente",
};

async function sessions() {
  const db = await getDb();
  const col = db.collection("whatsapp_sessions");
  await col.createIndex({ updatedAt: 1 }).catch(() => undefined);
  return col;
}

/** true se esta mensagem já foi processada (retry da Meta). */
async function alreadyProcessed(messageId: string): Promise<boolean> {
  const db = await getDb();
  const col = db.collection("whatsapp_processed");
  await col
    .createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 })
    .catch(() => undefined);
  try {
    await col.insertOne({
      _id: messageId as never,
      expireAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    return false;
  } catch (err) {
    if ((err as { code?: number })?.code === 11000) return true;
    throw err;
  }
}

async function loadSession(phone: string): Promise<Session | null> {
  const col = await sessions();
  const doc = await col.findOne({ _id: phone as never });
  return (doc as unknown as Session | null) ?? null;
}

async function saveSession(s: Session): Promise<void> {
  const col = await sessions();
  await col.updateOne(
    { _id: s._id as never },
    { $set: { ...s, updatedAt: new Date().toISOString() } },
    { upsert: true },
  );
}

function welcomeText(name: string, open: boolean, label: string, isMondayClosed: boolean): string {
  const hi = greeting(name);
  if (open) {
    return [
      `${hi} 🍔 Aqui é o *Urban Burguer* — sabor, atitude e qualidade.`,
      `Estamos *abertos agora* (${label.replace(/^Aberto agora · /, "")}).`,
      "",
      "Como posso te ajudar?",
      MENU_OPTIONS,
    ].join("\n");
  }
  if (isMondayClosed) {
    return [
      `${hi} 🍔 Aqui é o *Urban Burguer*.`,
      "Segunda é nosso dia de descanso — *abrimos terça às 18h*.",
      "Enquanto isso, dá uma olhada no cardápio 👇",
      "",
      "Como posso te ajudar?",
      MENU_OPTIONS,
    ].join("\n");
  }
  return [
    `${hi} 🍔 Aqui é o *Urban Burguer*.`,
    `Agora estamos *fechados* — ${label.replace(/^Fechado · /, "")}, e vamos até às 23h.`,
    "Você já pode ver o cardápio e deixar o pedido montado no site.",
    "",
    "Como posso te ajudar?",
    MENU_OPTIONS,
  ].join("\n");
}

const ORDER_CODE_RE = /\bUB-([A-Z0-9]{4})\b/i;

export async function handleWhatsAppMessage(msg: IncomingMessage): Promise<void> {
  const phone = msg.from.replace(/\D/g, "");
  if (!phone || !msg.id) return;
  if (await alreadyProcessed(msg.id)) return;

  const name = firstName(msg.profileName);
  const text = normalize(msg.text);
  const now = new Date();

  const existing = await loadSession(phone);
  const isNew = !existing;
  const session: Session = existing ?? {
    _id: phone,
    stage: "menu",
    optOut: false,
    handoffUntil: null,
    windowStart: now.toISOString(),
    windowCount: 0,
    updatedAt: now.toISOString(),
  };

  const reactivate = ["oi", "ola", "menu", "inicio", "reiniciar", "comecar"].includes(text);
  if (session.optOut && !reactivate) {
    await saveSession(session);
    return; // silêncio: cliente pediu para parar
  }
  if (session.optOut && reactivate) session.optOut = false;

  const handoffActive =
    session.stage === "handoff" &&
    session.handoffUntil !== null &&
    new Date(session.handoffUntil).getTime() > now.getTime();
  if (handoffActive && !["menu", "inicio", "reiniciar"].includes(text)) {
    await saveSession(session);
    return; // humano atendendo: bot não responde por cima
  }
  if (session.stage === "handoff") {
    session.stage = "menu";
    session.handoffUntil = null;
  }

  // Anti-abuso simples: teto de respostas por número numa janela curta.
  if (now.getTime() - new Date(session.windowStart).getTime() > RATE_WINDOW_MS) {
    session.windowStart = now.toISOString();
    session.windowCount = 0;
  }
  if (session.windowCount >= RATE_MAX_REPLIES) {
    console.warn(`WhatsApp rate limit para ${maskPhone(phone)}; resposta suprimida.`);
    await saveSession(session);
    return;
  }

  const reply = async (body: string) => {
    session.windowCount += 1;
    await sendWhatsAppText(phone, body);
  };

  try {
    // Opt-out em qualquer etapa.
    if (["parar", "sair", "cancelar mensagens"].includes(text)) {
      session.optOut = true;
      session.stage = "menu";
      await reply(
        `Pronto${name ? `, ${name}` : ""}. Você não vai mais receber mensagens automáticas nossas.\nSe mudar de ideia, é só mandar um *oi* por aqui. 🍔`,
      );
      return;
    }

    const menu = await loadMenu(true);
    const status = storeStatus(menu.settings, now);
    const mondayClosed =
      !status.open &&
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Fortaleza",
        weekday: "short",
      }).format(now) === "Mon";

    const sendWelcome = () =>
      reply(welcomeText(name, status.open, status.label, mondayClosed));

    // Código de pedido em qualquer mensagem: responde direto, sem menu.
    const codeMatch = msg.text.match(ORDER_CODE_RE);
    if (codeMatch || session.stage === "awaiting_order_code") {
      if (!codeMatch && !["menu", "inicio", "reiniciar", "6"].includes(text)) {
        await reply(
          "Não achei esse código por aqui. 🤔\nMe manda no formato *UB-XXXX*, igual aparece na tela de confirmação do site.\nSe preferir, digita *6* que chamo um atendente.",
        );
        return;
      }
      if (codeMatch) {
        session.stage = "menu";
        const code = `UB-${codeMatch[1].toUpperCase()}`;
        const db = await getDb();
        const order = await db
          .collection("orders")
          .findOne({ id: code }, { projection: { _id: 0, id: 1, status: 1, total: 1 } });
        if (!order) {
          await reply(
            `Não achei o pedido *${code}* por aqui. 🤔\nConfere o código na tela de confirmação do site e me manda de novo.\nSe preferir, digita *6* que chamo um atendente.`,
          );
        } else {
          // Só status e total: nunca telefone, endereço ou nome de terceiros.
          const st = STATUS_TEXT[order.status as OrderStatus] ?? String(order.status);
          await reply(
            [
              `Pedido *${code}*: ${st}`,
              `Total: ${brl(typeof order.total === "number" ? order.total : 0)}`,
              `Acompanha em tempo real aqui: ${SITE}/pedido/${code}`,
            ].join("\n"),
          );
        }
        return;
      }
      // Caiu em menu/6 durante a espera do código: segue o fluxo normal abaixo.
      session.stage = "menu";
    }

    const wants = (words: string[]) => words.some((w) => text === w || text.includes(w));

    if (text === "1" || wants(["cardapio", "menu do dia", "o que tem"])) {
      const cats = menu.categories.map((c) => c.name).join(", ");
      await reply(
        [
          "Nosso cardápio completo, com fotos e preços, está aqui 👇",
          SITE,
          "",
          `Tem ${cats}.`,
          "Achou o seu? É só montar o pedido no site que a gente prepara. 🔥",
        ].join("\n"),
      );
      return;
    }

    if (text === "2" || wants(["fazer pedido", "fazer um pedido", "quero pedir", "pedir"])) {
      if (status.open) {
        await reply(
          [
            "Bora pedir! 🔥 Monta seu pedido aqui, com adicionais e tudo:",
            SITE,
            "",
            "Ao finalizar, você recebe o código do pedido (ex.: UB-7K3Q).",
            "Me manda o código aqui que eu acompanho com você.",
          ].join("\n"),
        );
      } else {
        await reply(
          [
            `Ainda estamos fechados${name ? `, ${name}` : ""} — ${status.label.replace(/^Fechado · /, "")}.`,
            "Você já pode montar o carrinho no site e finalizar quando abrir:",
            SITE,
          ].join("\n"),
        );
      }
      return;
    }

    if (text === "3" || wants(["acompanhar", "status do pedido", "meu pedido"])) {
      session.stage = "awaiting_order_code";
      await reply(
        "Me manda o código do seu pedido, no formato *UB-XXXX*.\nEle aparece na tela de confirmação do site.",
      );
      return;
    }

    if (
      text === "4" ||
      wants(["taxa", "entrega", "horario", "aberto", "pagamento", "pix", "cartao"])
    ) {
      await reply(
        [
          "A taxa de entrega é *consultada no ato do pedido*, conforme o bairro.",
          "Funcionamos de *terça a domingo, das 18h às 23h*.",
          "Pagamento: PIX, cartão de crédito/débito na maquininha ou dinheiro.",
          "Monta o pedido no site que a gente confirma tudo com você:",
          SITE,
        ].join("\n"),
      );
      return;
    }

    if (text === "5" || wants(["promocao", "promocoes", "desconto", "oferta"])) {
      const promos = menu.products.filter((p) => isPromoActive(p));
      if (promos.length === 0) {
        await reply(
          `Hoje não tem promoção ativa${name ? `, ${name}` : ""} — mas o cardápio está completo e os combos valem muito a pena. Dá uma olhada 👇\n${SITE}`,
        );
      } else {
        const lines = promos.map(
          (p) => `• ${p.name}: de ~${brl(p.price)}~ por *${brl(effectivePrice(p))}*`,
        );
        await reply(
          ["🔥 Promoção rolando hoje:", ...lines, `Garanta a sua no site: ${SITE}`].join("\n"),
        );
      }
      return;
    }

    if (text === "6" || wants(["atendente", "humano", "falar com alguem"])) {
      session.stage = "handoff";
      session.handoffUntil = new Date(now.getTime() + HANDOFF_MS).toISOString();
      await reply(
        `Beleza${name ? `, ${name}` : ""}! Já chamei um atendente pra você. 🙋\nEnquanto ele não responde, me conta aqui o que você precisa.\nSe quiser voltar ao menu automático, digita *menu*.`,
      );
      return;
    }

    if (reactivate || ["oi", "ola", "boa noite", "boa tarde", "bom dia"].some((w) => text === w || text.startsWith(`${w} `) || text.startsWith(`${w}!`))) {
      session.stage = "menu";
      await sendWelcome();
      return;
    }

    if (msg.type !== "text" && msg.type !== "interactive" && msg.type !== "button") {
      await reply(
        `Recebi sua mensagem${name ? `, ${name}` : ""}! Por aqui eu consigo ajudar melhor por texto. 😅\nEscolhe uma opção ou digita *menu*:`,
      );
      await reply(MENU_OPTIONS);
      return;
    }

    if (isNew) {
      await sendWelcome();
      return;
    }

    await reply(
      `Não entendi dessa vez${name ? `, ${name}` : ""}. 😅\nEscolhe uma opção aqui embaixo ou digita *menu* pra recomeçar.\n\n${MENU_OPTIONS}`,
    );
  } finally {
    await saveSession(session).catch((err) =>
      console.error("WhatsApp saveSession falhou:", err instanceof Error ? err.message : err),
    );
  }
}
