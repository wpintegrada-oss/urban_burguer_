import type { Document } from "mongodb";
import { getDb } from "./db";
import {
  DEFAULT_ADDONS,
  DEFAULT_CATEGORIES,
  DEFAULT_PRODUCTS,
  DEFAULT_SETTINGS,
  MENU_VERSION,
} from "../../shared/menu";
import { byOrder } from "../../shared/pricing";
import { normalizeOpeningHours } from "../../shared/hours";
import type { Addon, Category, Menu, MenuItem, Settings } from "../../shared/types";

let seedPromise: Promise<void> | null = null;

/**
 * Garante que o banco esteja na versão atual do cardápio (MENU_VERSION).
 *
 * - Banco vazio: nasce já na versão atual, com as configurações padrão.
 * - Banco em versão antiga: substitui categorias, produtos e adicionais
 *   pelos novos padrões (cardápio real v2), preservando o documento de
 *   configurações editado no painel (hero, PIX, horário etc.) e todos os
 *   pedidos. Só preenche `deliveryArea` se estiver vazio.
 * - Banco já na versão atual: não faz nada — edições futuras do painel
 *   nunca são apagadas por esta migração.
 *
 * Idempotente e seguro sob concorrência: a substituição é feita com
 * replaceOne+upsert por id e remoção dos ids que saíram, e a marca de
 * versão só é gravada no fim. Se algo falhar no meio, a próxima chamada
 * tenta de novo. Chamadas simultâneas na mesma instância compartilham a
 * mesma promessa.
 */
export function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = migrateMenu().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function replaceCollection(
  db: Awaited<ReturnType<typeof getDb>>,
  name: string,
  items: { id: string }[],
): Promise<void> {
  const col = db.collection(name);
  await col.bulkWrite(
    items.map((it) => ({
      replaceOne: { filter: { id: it.id }, replacement: { ...it }, upsert: true },
    })),
    { ordered: false },
  );
  await col.deleteMany({ id: { $nin: items.map((it) => it.id) } });
}

async function migrateMenu(): Promise<void> {
  const db = await getDb();
  const settings = db.collection("settings");

  const existing = await settings.findOne({ _id: "main" as never });
  const currentVersion =
    typeof existing?.menuVersion === "number" ? existing.menuVersion : 0;
  if (existing?.seeded && currentVersion >= MENU_VERSION) return;

  await replaceCollection(db, "categories", DEFAULT_CATEGORIES);
  await replaceCollection(db, "addons", DEFAULT_ADDONS);
  await replaceCollection(db, "products", DEFAULT_PRODUCTS);

  const deliveryAreaVazia =
    typeof existing?.deliveryArea !== "string" || existing.deliveryArea.trim() === "";
  // Sem deliveryArea aqui: ela vai no $set abaixo (o MongoDB não aceita o
  // mesmo campo em $setOnInsert e $set na mesma operação).
  const { deliveryArea: _deliveryAreaPadrao, ...settingsPadrao } = DEFAULT_SETTINGS;
  await settings.updateOne(
    { _id: "main" as never },
    {
      // Banco vazio nasce com as configurações padrão; banco existente
      // mantém tudo o que foi editado no painel.
      $setOnInsert: { ...settingsPadrao },
      $set: {
        seeded: true,
        menuVersion: MENU_VERSION,
        ...(deliveryAreaVazia
          ? { deliveryArea: DEFAULT_SETTINGS.deliveryArea }
          : {}),
      },
    },
    { upsert: true },
  );
}

const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const text = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

export function toCategory(d: Document): Category {
  return {
    id: text(d.id),
    name: text(d.name),
    icon: (text(d.icon, "Flame") || "Flame") as Category["icon"],
    description: text(d.description),
    order: num(d.order, 0),
    active: d.active !== false,
  };
}

export function toAddon(d: Document): Addon {
  return { id: text(d.id), name: text(d.name), price: num(d.price, 0), active: d.active !== false };
}

export function toProduct(d: Document): MenuItem {
  return {
    id: text(d.id),
    categoryId: text(d.categoryId),
    name: text(d.name),
    price: num(d.price, 0),
    description: text(d.description),
    image: text(d.image),
    badge: text(d.badge),
    addons: Array.isArray(d.addons) ? d.addons.map(String) : [],
    promoPrice: typeof d.promoPrice === "number" ? d.promoPrice : null,
    promoUntil: text(d.promoUntil),
    order: num(d.order, 0),
    active: d.active !== false,
  };
}

export function toSettings(d: Document | null): Settings {
  const s: Record<string, unknown> = d ?? {};
  const pick = <K extends keyof Settings>(k: K): Settings[K] =>
    (typeof s[k] === "string" ? s[k] : DEFAULT_SETTINGS[k]) as Settings[K];
  return {
    name: pick("name"),
    tagline: pick("tagline"),
    heroTitle: pick("heroTitle"),
    heroAccent: pick("heroAccent"),
    heroSubtitle: pick("heroSubtitle"),
    heroImage: pick("heroImage"),
    whatsappNumber: pick("whatsappNumber"),
    whatsappDisplay: pick("whatsappDisplay"),
    instagram: pick("instagram"),
    hours: pick("hours"),
    pixKey: pick("pixKey"),
    pixQr: pick("pixQr"),
    // Registro antigo sem horário estruturado → padrão ter–dom 18h–23h.
    openingHours: normalizeOpeningHours(s.openingHours),
    // Estrutura de entrega desligada enquanto não houver dado real no banco.
    deliveryFee:
      typeof s.deliveryFee === "number" && Number.isFinite(s.deliveryFee) && s.deliveryFee >= 0
        ? s.deliveryFee
        : null,
    deliveryTime: text(s.deliveryTime),
    deliveryArea: text(s.deliveryArea),
    pickupEnabled: s.pickupEnabled === true,
    storeAddress: text(s.storeAddress),
  };
}

/**
 * onlyActive = true  → o que o cliente vê (e o que vale para pedidos).
 * onlyActive = false → tudo, inclusive desativados (painel admin).
 */
export async function loadMenu(onlyActive: boolean): Promise<Menu> {
  await ensureSeeded();
  const db = await getDb();
  const opts = { projection: { _id: 0 } };
  const [catDocs, prodDocs, addonDocs, settingsDoc] = await Promise.all([
    db.collection("categories").find({}, opts).toArray(),
    db.collection("products").find({}, opts).toArray(),
    db.collection("addons").find({}, opts).toArray(),
    db.collection("settings").findOne({ _id: "main" as never }),
  ]);

  let categories = catDocs.map(toCategory);
  let products = prodDocs.map(toProduct);
  let addons = addonDocs.map(toAddon);

  if (onlyActive) {
    categories = categories.filter((c) => c.active);
    const catIds = new Set(categories.map((c) => c.id));
    addons = addons.filter((a) => a.active);
    const addonIds = new Set(addons.map((a) => a.id));
    products = products
      .filter((p) => p.active && catIds.has(p.categoryId))
      .map((p) => ({ ...p, addons: p.addons.filter((id) => addonIds.has(id)) }));
  }

  return {
    categories: categories.sort(byOrder),
    products: products.sort(byOrder),
    addons: addons.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    settings: toSettings(settingsDoc),
  };
}
