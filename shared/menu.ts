import type {
  Addon,
  Category,
  IconName,
  Menu,
  MenuItem,
  OrderStatus,
  PaymentMethod,
  Settings,
} from "./types";

export type { Addon, Category, MenuItem } from "./types";

// ──────────────────────────────────────────────────────────────────────────
// CARDÁPIO REAL DO URBAN BURGUER (versão 2, 16/12/2026).
// Transcrito do menu enviado por Welson, com confirmações dele:
// bebidas Guaraná/Fanta R$ 6 e Coca/Coca Zero R$ 8; Combo O Padrinho e
// Combo Clássico Bacon SEM batata. Estes dados preenchem o banco na
// primeira vez e na migração de versão (api/_lib/menuStore.ts). Depois
// disso, tudo é editado pelo painel /admin — não precisa mexer aqui.
// ──────────────────────────────────────────────────────────────────────────

/** Versão do cardápio. Subir este número força a migração no banco. */
export const MENU_VERSION = 2;

const IMG = {
  burgerA: "https://images.pexels.com/photos/18987002/pexels-photo-18987002.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
  burgerB: "https://images.pexels.com/photos/109400/pexels-photo-109400.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
  burgerC: "https://images.unsplash.com/photo-1788601405398-e8a4d3a6d7c9?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NTYxOTF8MHwxfHNlYXJjaHwxfHxhcnRpc2FuJTIwYnVyZ2VyJTIwZGFyayUyMGJhY2tncm91bmR8ZW58MHx8fHwxNzkyNTA2NTM5fDA&ixlib=rb-4.1.0&q=85",
  friesBasket: "https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NTY2NzR8MHwxfHNlYXJjaHwxfHxjcmlzcHklMjBmcmVuY2glMjBmcmllcyUyMGRhcmt8ZW58MHx8fHwxNzkyNTA2NTQzfDA&ixlib=rb-4.1.0&q=85",
  friesLoaded: "https://images.unsplash.com/photo-1518013431117-eb1465fa5752?crop=entropy&cs=srgb&fm=jpg&ixid=M3w3NTY2NzR8MHwxfHNlYXJjaHwyfHxjcmlzcHklMjBmcmVuY2glMjBmcmllcyUyMGRhcmt8ZW58MHx8fHwxNzkyNTA2NTQzfDA&ixlib=rb-4.1.0&q=85",
  can: "https://images.pexels.com/photos/4113653/pexels-photo-4113653.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
  colaIce: "https://images.pexels.com/photos/33469209/pexels-photo-33469209.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
};

export const DEFAULT_SETTINGS: Settings = {
  name: "Urban Burguer",
  tagline: "Hamburgueria Artesanal",
  heroTitle: "Burgers feitos na chapa,",
  heroAccent: "entregues quentes.",
  heroSubtitle:
    "Peça online seus burgers, combos, porções e batatas recheadas. Entrega rápida e confirmação pelo WhatsApp.",
  heroImage: IMG.burgerA,
  whatsappNumber: "5586998166138",
  whatsappDisplay: "(86) 99816-6138",
  instagram: "urbanburguer__the",
  hours: "terça a domingo, das 18h às 23h",
  pixKey: "",
  pixQr: "",
  // Horário estruturado (selo aberto/fechado). O banco/painel manda no site
  // ao vivo; isto aqui é só carga inicial/reserva.
  openingHours: { days: [0, 2, 3, 4, 5, 6], openTime: "18:00", closeTime: "23:00" },
  // Taxa sem valor inventado: o menu diz para consultar no ato do pedido.
  // deliveryFee continua null (desligada); só o texto é exibido.
  deliveryFee: null,
  deliveryTime: "",
  deliveryArea: "Taxa de entrega: consulte no ato do pedido",
  pickupEnabled: false,
  storeAddress: "",
};

const cat = (id: string, name: string, icon: IconName, description: string): Omit<Category, "order" | "active"> => ({
  id,
  name,
  icon,
  description,
});

export const DEFAULT_CATEGORIES: Category[] = [
  cat("especiais", "Especiais", "Flame", "Burgers artesanais da casa, com blend 130g e molhos especiais"),
  cat("classicos", "Clássicos", "Award", "Receitas da casa com blend 130g e sabor inconfundível"),
  cat("tradicionais", "Tradicionais", "UtensilsCrossed", "Os favoritos de sempre, com blend 90g e maionese da casa"),
  cat("combos-especiais", "Combos Especiais", "Sparkles", "Burger da casa acompanhado de bebida gelada"),
  cat("combos-tradicionais", "Combos Tradicionais", "Layers", "Burger tradicional com refrigerante lata"),
  cat("porcoes", "Porções", "Boxes", "Petiscos perfeitos para compartilhar ou saborear sozinho"),
  cat("batatas-recheadas", "Batatas Recheadas", "Zap", "Batatas recheadas bem servidas, a R$ 26"),
  cat("bebidas", "Bebidas", "GlassWater", "Refrigerantes lata bem gelados"),
].map((c, i) => ({ ...c, order: (i + 1) * 10, active: true }));

const addon = (id: string, name: string, price: number): Addon => ({ id, name, price, active: true });

// Adicionais exatamente como no menu real (10 itens).
export const DEFAULT_ADDONS: Addon[] = [
  addon("blend-carne-frango", "Blend de carne / blend de frango", 5.0),
  addon("carne-desfiada", "Carne desfiada", 5.0),
  addon("bacon", "Bacon", 3.0),
  addon("queijo", "Queijo", 3.0),
  addon("ovo", "Ovo", 2.0),
  addon("salada", "Salada", 2.0),
  addon("presunto", "Presunto", 2.0),
  addon("calabresa", "Calabresa", 2.0),
  addon("cebola-caramelizada", "Cebola caramelizada", 2.0),
  addon("molho-da-casa", "Maionese da casa / molho da casa", 2.0),
];

type RawItem = Omit<MenuItem, "order" | "active" | "badge" | "promoPrice" | "promoUntil"> & { badge?: string };

// Adicionais pertinentes por tipo de item.
const BURGER_ADDONS = [
  "blend-carne-frango",
  "carne-desfiada",
  "bacon",
  "queijo",
  "ovo",
  "salada",
  "presunto",
  "calabresa",
  "cebola-caramelizada",
  "molho-da-casa",
];
const PORCAO_ADDONS = ["carne-desfiada", "bacon", "queijo", "molho-da-casa"];

const RAW_ITEMS: RawItem[] = [
  // ── Especiais ──────────────────────────────────────────────────────────
  {
    id: "esp-o-chefao",
    categoryId: "especiais",
    name: "O Chefão",
    price: 34.0,
    description: "Pão, 2 blends 130g, 2 queijos, 2 presunto, 2 ovos, calabresa, bacon, milho, salada, batata palha e molho da casa.",
    image: IMG.burgerA,
    addons: BURGER_ADDONS,
  },
  {
    id: "esp-o-magnata",
    categoryId: "especiais",
    name: "O Magnata",
    price: 32.0,
    description: "Pão, blend 130g, queijo, presunto, ovo, salada e geleia de abacaxi da casa.",
    image: IMG.burgerB,
    addons: BURGER_ADDONS,
  },
  {
    id: "esp-o-patrao",
    categoryId: "especiais",
    name: "O Patrão",
    price: 26.0,
    description: "Pão, blend 130g, queijo, presunto, ovo, salada, geleia de abacaxi com pimenta e maionese da casa.",
    image: IMG.burgerC,
    addons: BURGER_ADDONS,
  },
  // ── Clássicos ──────────────────────────────────────────────────────────
  {
    id: "clas-o-padrinho",
    categoryId: "classicos",
    name: "O Padrinho",
    price: 22.0,
    description: "Pão, blend 130g, queijo, salada coleslaw, bacon e molho da casa.",
    image: IMG.burgerB,
    addons: BURGER_ADDONS,
  },
  {
    id: "clas-o-comandante",
    categoryId: "classicos",
    name: "O Comandante",
    price: 22.0,
    description: "Pão, blend de frango 130g, queijo, calabresa, cebola caramelizada e molho da casa.",
    image: IMG.burgerA,
    addons: BURGER_ADDONS,
  },
  // ── Tradicionais ───────────────────────────────────────────────────────
  {
    id: "trad-o-classico-bacon",
    categoryId: "tradicionais",
    name: "O Clássico Bacon",
    price: 15.0,
    description: "Pão, blend 90g, queijo, bacon e maionese da casa.",
    image: IMG.burgerC,
    addons: BURGER_ADDONS,
  },
  {
    id: "trad-o-classico-egg",
    categoryId: "tradicionais",
    name: "O Clássico Egg",
    price: 14.0,
    description: "Pão, blend 90g, queijo, ovo e maionese da casa.",
    image: IMG.burgerA,
    addons: BURGER_ADDONS,
  },
  {
    id: "trad-o-classico-salad",
    categoryId: "tradicionais",
    name: "O Clássico Salad",
    price: 13.0,
    description: "Pão, blend 90g, queijo, alface, tomate e maionese da casa.",
    image: IMG.burgerB,
    addons: BURGER_ADDONS,
  },
  // ── Combos Especiais ───────────────────────────────────────────────────
  {
    id: "combo-o-magnata",
    categoryId: "combos-especiais",
    name: "Combo O Magnata",
    price: 45.0,
    description: "O Magnata + batata simples + guaraná lata.",
    image: IMG.burgerC,
    addons: BURGER_ADDONS,
  },
  {
    id: "combo-o-padrinho",
    categoryId: "combos-especiais",
    name: "Combo O Padrinho",
    price: 35.0,
    description: "O Padrinho + Coca-Cola.",
    image: IMG.burgerA,
    addons: BURGER_ADDONS,
  },
  // ── Combos Tradicionais ────────────────────────────────────────────────
  {
    id: "combo-classico-bacon",
    categoryId: "combos-tradicionais",
    name: "Combo Clássico Bacon",
    price: 23.0,
    description: "O Clássico Bacon + guaraná lata.",
    image: IMG.burgerB,
    addons: BURGER_ADDONS,
  },
  {
    id: "combo-classico-egg",
    categoryId: "combos-tradicionais",
    name: "Combo Clássico Egg",
    price: 22.0,
    description: "O Clássico Egg + batata pequena + Coca-Cola lata.",
    image: IMG.burgerC,
    addons: BURGER_ADDONS,
  },
  {
    id: "combo-classico-salad",
    categoryId: "combos-tradicionais",
    name: "Combo Clássico Salad",
    price: 21.0,
    description: "O Clássico Salad + batata pequena + guaraná lata.",
    image: IMG.burgerA,
    addons: BURGER_ADDONS,
  },
  // ── Porções ────────────────────────────────────────────────────────────
  {
    id: "porcao-batata-simples",
    categoryId: "porcoes",
    name: "Batata simples",
    price: 15.0,
    description: "Porção de batata frita simples.",
    image: IMG.friesBasket,
    addons: PORCAO_ADDONS,
  },
  {
    id: "porcao-batata-bacon-cheddar",
    categoryId: "porcoes",
    name: "Batata com bacon e cheddar",
    price: 22.0,
    description: "Batata frita com bacon e cheddar.",
    image: IMG.friesLoaded,
    addons: PORCAO_ADDONS,
  },
  {
    id: "porcao-pasteizinhos",
    categoryId: "porcoes",
    name: "Porção de pasteizinhos (10 unid.)",
    price: 18.0,
    description: "Dez pasteizinhos para compartilhar.",
    image: IMG.friesBasket,
    addons: ["molho-da-casa"],
  },
  {
    id: "porcao-tirinhas-de-frango",
    categoryId: "porcoes",
    name: "Tirinhas de frango",
    price: 24.0,
    description: "Porção de tirinhas de frango.",
    image: IMG.friesLoaded,
    addons: PORCAO_ADDONS,
  },
  // ── Batatas Recheadas ──────────────────────────────────────────────────
  {
    id: "batata-carne-requeijao",
    categoryId: "batatas-recheadas",
    name: "Carne e requeijão",
    price: 26.0,
    description: "Batata recheada com carne desfiada e requeijão cremoso.",
    image: IMG.friesLoaded,
    addons: PORCAO_ADDONS,
  },
  {
    id: "batata-frango-bacon-queijo",
    categoryId: "batatas-recheadas",
    name: "Frango, bacon e queijo",
    price: 26.0,
    description: "Batata recheada com frango desfiado, bacon e queijo muçarela.",
    image: IMG.friesBasket,
    addons: PORCAO_ADDONS,
  },
  {
    id: "batata-pizza",
    categoryId: "batatas-recheadas",
    name: "Pizza",
    price: 26.0,
    description: "Batata recheada com queijo, presunto e milho.",
    image: IMG.friesLoaded,
    addons: PORCAO_ADDONS,
  },
  // ── Bebidas (preços confirmados por Welson: Guaraná/Fanta R$ 6,
  //    Coca/Coca Zero R$ 8) ──────────────────────────────────────────────
  {
    id: "bebida-guarana-lata",
    categoryId: "bebidas",
    name: "Guaraná lata",
    price: 6.0,
    description: "Refrigerante de guaraná em lata, bem gelado.",
    image: IMG.can,
    addons: [],
  },
  {
    id: "bebida-coca-cola-lata",
    categoryId: "bebidas",
    name: "Coca-Cola lata",
    price: 8.0,
    description: "Coca-Cola em lata, bem gelada.",
    image: IMG.colaIce,
    addons: [],
  },
  {
    id: "bebida-coca-cola-zero-lata",
    categoryId: "bebidas",
    name: "Coca-Cola Zero lata",
    price: 8.0,
    description: "Coca-Cola Zero em lata, bem gelada.",
    image: IMG.colaIce,
    addons: [],
  },
  {
    id: "bebida-fanta-laranja-lata",
    categoryId: "bebidas",
    name: "Fanta Laranja lata",
    price: 6.0,
    description: "Fanta Laranja em lata, bem gelada.",
    image: IMG.can,
    addons: [],
  },
  {
    id: "bebida-fanta-uva-lata",
    categoryId: "bebidas",
    name: "Fanta Uva lata",
    price: 6.0,
    description: "Fanta Uva em lata, bem gelada.",
    image: IMG.can,
    addons: [],
  },
];

export const DEFAULT_PRODUCTS: MenuItem[] = RAW_ITEMS.map((p, i) => ({
  ...p,
  badge: p.badge ?? "",
  promoPrice: null,
  promoUntil: "",
  order: (i + 1) * 10,
  active: true,
}));

export const DEFAULT_MENU: Menu = {
  categories: DEFAULT_CATEGORIES,
  products: DEFAULT_PRODUCTS,
  addons: DEFAULT_ADDONS,
  settings: DEFAULT_SETTINGS,
};

// ──────────────────────────────────────────────────────────────────────────
// Partes fixas (não editáveis pelo painel)
// ──────────────────────────────────────────────────────────────────────────

export const PAYMENT_METHODS: { id: PaymentMethod; name: string; desc: string; icon: "QrCode" | "CreditCard" | "Banknote" }[] = [
  { id: "pix", name: "PIX (Instantâneo)", desc: "QR code e chave no pedido", icon: "QrCode" },
  { id: "cartao_credito", name: "Cartão de Crédito", desc: "Maquininha na entrega", icon: "CreditCard" },
  { id: "cartao_debito", name: "Cartão de Débito", desc: "Maquininha na entrega", icon: "CreditCard" },
  { id: "dinheiro", name: "Dinheiro", desc: "Informe se precisa de troco", icon: "Banknote" },
];

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  pix: "PIX",
  cartao_credito: "Cartão de Crédito",
  cartao_debito: "Cartão de Débito",
  dinheiro: "Dinheiro",
};

export const STATUS_STEPS: { id: OrderStatus; label: string; badge: string }[] = [
  { id: "recebido", label: "Pedido Recebido", badge: "bg-yellow-500 text-black" },
  { id: "preparando", label: "Na Chapa / Preparando", badge: "bg-orange-500 text-white" },
  { id: "saiu_entrega", label: "Saiu para Entrega", badge: "bg-blue-500 text-white" },
  { id: "entregue", label: "Entregue", badge: "bg-emerald-500 text-white" },
  { id: "cancelado", label: "Cancelado", badge: "bg-red-500 text-white" },
];

export const STATUS_IDS: OrderStatus[] = STATUS_STEPS.map((s) => s.id);
