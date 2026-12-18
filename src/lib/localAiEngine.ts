import { evaluateCalculatorExpression } from './calcMath';
import { addDaysIso, formatCurrency, formatDateBr, getTodayIsoDate, getWeekdayName } from './format';
import type {
  AgendaAiMessage,
  AgendaProposedAction,
  AiMemory,
  Appointment,
  BusinessHours,
  Client,
  EvoConversation,
  EvoMessage,
  Product,
  SalonSettings,
  Service,
} from '../types';

const AI_STORAGE_KEY = 'capelli_local_ai_v1';

interface LocalAiStore {
  conversations: EvoConversation[];
  messages: EvoMessage[];
  memories: AiMemory[];
  agendaMessages: AgendaAiMessage[];
}

function loadAiStore(): LocalAiStore {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalAiStore>;
      return {
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        agendaMessages: Array.isArray(parsed.agendaMessages) ? parsed.agendaMessages : [],
      };
    }
  } catch {
    // ignore storage parse failure
  }
  return { conversations: [], messages: [], memories: [], agendaMessages: [] };
}

function saveAiStore(store: LocalAiStore): void {
  try {
    localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// ==========================================
// LONG-TERM MEMORY MANAGEMENT
// ==========================================

export function getLocalMemories(): AiMemory[] {
  const store = loadAiStore();
  return [...store.memories].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteLocalMemory(id: string): void {
  const store = loadAiStore();
  store.memories = store.memories.filter((m) => m.id !== id);
  saveAiStore(store);
}

export function clearLocalMemories(): void {
  const store = loadAiStore();
  store.memories = [];
  saveAiStore(store);
}

export function mergeExternalMemories(external: AiMemory[]): void {
  if (!external.length) return;
  const store = loadAiStore();
  let changed = false;
  for (const m of external) {
    if (!store.memories.some((x) => x.factKey === m.factKey)) {
      store.memories.push(m);
      changed = true;
    }
  }
  if (changed) saveAiStore(store);
}

function upsertMemory(
  store: LocalAiStore,
  factKey: string,
  factText: string,
  category: AiMemory['category'],
  sourceConversationId: string | null
): AiMemory {
  const now = new Date().toISOString();
  const idx = store.memories.findIndex((m) => m.factKey === factKey);
  if (idx >= 0) {
    store.memories[idx] = {
      ...store.memories[idx],
      factText,
      category,
      sourceConversationId,
      updatedAt: now,
    };
    return store.memories[idx];
  }
  const created: AiMemory = {
    id: newId(),
    factKey,
    factText,
    category,
    sourceConversationId,
    createdAt: now,
    updatedAt: now,
  };
  store.memories.unshift(created);
  return created;
}

export function extractAndSaveLocalMemories(
  userMessage: string,
  sourceConversationId: string | null = null
): AiMemory[] {
  const raw = userMessage.trim();
  if (raw.length < 6) return [];

  const store = loadAiStore();
  const saved: AiMemory[] = [];
  const norm = normalizeText(raw);

  // Forget requests
  if (/(esquec|apag|remov|delet).*(nome do salao|salao)/.test(norm)) {
    store.memories = store.memories.filter((m) => m.factKey !== 'nome_salao');
    saveAiStore(store);
    return [];
  }

  // Salon name ("meu salao se chama Studio Meraki", "o nome do meu salao e Studio Meraki", "meu espaco se chama...")
  const salonNameMatch = raw.match(
    /(?:meu\s+(?:sal[aã]o|espa[cç]o|studio|est[uú]dio)\s+(?:se\s+chama|chama-se|chama|[eé])|(?:o\s+)?nome\s+do\s+(?:meu\s+)?(?:sal[aã]o|espa[cç]o|studio|est[uú]dio)\s+[eé])\s*[:\-–]?\s*[""']?([A-Za-zÀ-ÿ0-9&.\- ]{2,50})[""']?(?:[.!?\n,;]|$)/i
  );
  if (salonNameMatch && salonNameMatch[1]) {
    const val = salonNameMatch[1].trim().replace(/[.!?,;]+$/, '');
    if (val.length >= 2 && !/^(qual|como|onde|o que|meu)$/i.test(normalizeText(val))) {
      saved.push(upsertMemory(store, 'nome_salao', `O nome do salão é ${val}.`, 'salao', sourceConversationId));
    }
  }

  // Owner name ("meu nome e ...", "me chamo ...", "eu sou a ...")
  const ownerMatch = raw.match(
    /(?:meu\s+nome\s+[eé]|me\s+chamo|pode\s+me\s+chamar\s+de)\s+([A-Za-zÀ-ÿ ]{2,40})(?:[.!?\n,;]|$)/i
  );
  if (ownerMatch && ownerMatch[1]) {
    const val = ownerMatch[1].trim().replace(/[.!?,;]+$/, '');
    if (val.length >= 2 && !/^(qual|como)$/i.test(normalizeText(val))) {
      saved.push(
        upsertMemory(store, 'nome_proprietaria', `O nome da proprietária é ${val}.`, 'proprietaria', sourceConversationId)
      );
    }
  }

  // City / Neighborhood
  const cityMatch = raw.match(
    /(?:meu\s+sal[aã]o\s+fica\s+em|fico\s+em|estou\s+em|minha\s+cidade\s+[eé]|atendo\s+em)\s+([A-Za-zÀ-ÿ0-9,\- ]{2,50})(?:[.!?\n;]|$)/i
  );
  if (cityMatch && cityMatch[1]) {
    const val = cityMatch[1].trim().replace(/[.!?,;]+$/, '');
    if (val.length >= 2) {
      saved.push(
        upsertMemory(store, 'localizacao_salao', `O salão atende em ${val}.`, 'salao', sourceConversationId)
      );
    }
  }

  // Preferred brands / specialties
  const brandMatch = raw.match(
    /(?:trabalho\s+com\s+a?\s*marcas?|uso\s+(?:a\s+marca|produtos\s+da)|minha\s+marca\s+preferida\s+[eé])\s+([A-Za-zÀ-ÿ0-9,&.\- ]{2,60})(?:[.!?\n;]|$)/i
  );
  if (brandMatch && brandMatch[1]) {
    const val = brandMatch[1].trim().replace(/[.!?,;]+$/, '');
    if (val.length >= 2) {
      saved.push(
        upsertMemory(store, 'marcas_preferidas', `Marcas preferidas do salão: ${val}.`, 'preferencia', sourceConversationId)
      );
    }
  }

  const specialtyMatch = raw.match(
    /(?:minha\s+especialidade\s+[eé]|sou\s+especialista\s+em|meu\s+carro[\-\s]chefe\s+[eé])\s+([A-Za-zÀ-ÿ0-9,\- ]{3,70})(?:[.!?\n;]|$)/i
  );
  if (specialtyMatch && specialtyMatch[1]) {
    const val = specialtyMatch[1].trim().replace(/[.!?,;]+$/, '');
    if (val.length >= 3) {
      saved.push(
        upsertMemory(store, 'especialidade_salao', `Especialidade principal: ${val}.`, 'negocio', sourceConversationId)
      );
    }
  }

  // Explicit remember requests ("lembre que ...", "guarde que ...", "anote que ...")
  const explicitMatch = raw.match(
    /(?:lembre(?:-se)?\s+(?:que|de\s+que)|guarde\s+(?:que|isso)|anote\s+(?:que|a[ií]))\s+(.{5,220})(?:[.!?\n]|$)/i
  );
  if (explicitMatch && explicitMatch[1] && saved.length === 0) {
    const fact = explicitMatch[1].trim().replace(/[.!?,;]+$/, '');
    const keySlug = normalizeText(fact)
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (fact.length >= 5 && keySlug) {
      saved.push(upsertMemory(store, `nota_${keySlug}`, fact, 'geral', sourceConversationId));
    }
  }

  if (saved.length > 0) {
    saveAiStore(store);
  }
  return saved;
}

// ==========================================
// EVO AI CONVERSATIONS & LOCAL ENGINE
// ==========================================

export function getLocalEvoConversations(): EvoConversation[] {
  const store = loadAiStore();
  return [...store.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function createLocalEvoConversation(title = 'Nova conversa'): EvoConversation {
  const store = loadAiStore();
  const now = new Date().toISOString();
  const conv: EvoConversation = {
    id: newId(),
    title,
    createdAt: now,
    updatedAt: now,
  };
  store.conversations.unshift(conv);
  saveAiStore(store);
  return conv;
}

export function deleteLocalEvoConversation(id: string): void {
  const store = loadAiStore();
  store.conversations = store.conversations.filter((c) => c.id !== id);
  store.messages = store.messages.filter((m) => m.conversationId !== id);
  saveAiStore(store);
}

export function getLocalEvoMessages(conversationId: string): EvoMessage[] {
  const store = loadAiStore();
  return store.messages
    .filter((m) => m.conversationId === conversationId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export interface LocalSalonContext {
  salonName: string;
  evoAiTone?: string;
  clients: Client[];
  services: Service[];
  products: Product[];
  todayAppointments: Appointment[];
  todayRevenue?: number;
  monthRevenue?: number;
  goals?: SalonSettings['goals'];
}

function tryEvaluateMathPrompt(raw: string): string | null {
  const norm = normalizeText(raw);

  // Percentage pattern: "30% de 450" or "quanto e 15% de 280"
  const pctMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:de|sobre)\s*(\d+(?:[.,]\d+)?)/i);
  if (pctMatch) {
    const pct = Number(pctMatch[1].replace(',', '.'));
    const base = Number(pctMatch[2].replace(',', '.'));
    if (Number.isFinite(pct) && Number.isFinite(base)) {
      const value = (pct * base) / 100;
      return `**Resultado do cálculo:**\n\n- ${pct}% de ${base} = **${value.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}** (ou **${formatCurrency(value)}** se for valor em reais)\n- Valor somado (+${pct}%): **${(base + value).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}**\n- Valor com desconto (-${pct}%): **${(base - value).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}**`;
    }
  }

  // Direct expression match e.g. "quanto e 125,50 + 89,90" or "120 * 3"
  const exprMatch = raw.match(
    /(?:quanto\s+[eé]|calcule|resultado\s+de|soma\s+de)?\s*([-+]?\d[\d.,\s+\-*/×÷x()]*\d)\s*[?=]?$/i
  );
  if (exprMatch && /[+\-*/×÷x]/.test(exprMatch[1]) && !/\d{2}\/\d{2}/.test(exprMatch[1])) {
    const cleaned = exprMatch[1]
      .replace(/\s+/g, '')
      .replace(/,/g, '.')
      .replace(/×|x/gi, '*')
      .replace(/÷/g, '/');
    const result = evaluateCalculatorExpression(cleaned);
    if (result.ok) {
      return `**Resultado exato:** **${result.formatted}**\n\nExpressão calculada sem erro de arredondamento: \`${exprMatch[1].trim()}\`.`;
    }
  }

  if (norm.includes('dividir') && /\d/.test(norm)) {
    const nums = raw.match(/\d+(?:[.,]\d+)?/g);
    if (nums && nums.length >= 2) {
      const a = Number(nums[0].replace(',', '.'));
      const b = Number(nums[1].replace(',', '.'));
      if (b !== 0) {
        const res = a / b;
        return `**${a.toLocaleString('pt-BR')} ÷ ${b.toLocaleString('pt-BR')} = ${res.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}**`;
      }
    }
  }

  return null;
}

function getMemoryValue(memories: AiMemory[], key: string): string | null {
  const found = memories.find((m) => m.factKey === key);
  return found ? found.factText : null;
}

export function generateLocalEvoReply(
  userMessage: string,
  memories: AiMemory[],
  savedNow: AiMemory[],
  ctx: LocalSalonContext
): string {
  const norm = normalizeText(userMessage);
  const salonNameFromMemory = getMemoryValue(memories, 'nome_salao');
  const displaySalon = salonNameFromMemory
    ? salonNameFromMemory.replace(/^O nome do salão é\s+/i, '').replace(/\.$/, '')
    : ctx.salonName || 'CAPELLI';

  // 1. User just taught something new
  if (savedNow.length > 0 && !norm.includes('?') && norm.length < 110) {
    const list = savedNow.map((m) => `- ${m.factText}`).join('\n');
    return `Perfeito, guardei na minha memória permanente para sempre lembrar:\n\n${list}\n\nPode contar comigo sempre que precisar retomar essa informação, mesmo em conversas futuras.`;
  }

  // 2. Memory recall questions
  if (
    /(qual|como).*(nome.*salao|salao.*chama|chama.*salao)/.test(norm) ||
    /nome do meu salao/.test(norm)
  ) {
    if (salonNameFromMemory) {
      return `O nome do seu salão é **${displaySalon}**! Guardei essa informação na minha memória permanente.`;
    }
    return `No sistema o salão está configurado como **${ctx.salonName || 'CAPELLI'}**. Se o nome comercial for outro (por exemplo, *"meu salão se chama..."*), me diga agora que eu salvo na minha memória permanente.`;
  }

  if (/(qual.*meu nome|como.*me chamo|quem sou)/.test(norm)) {
    const ownerMem = getMemoryValue(memories, 'nome_proprietaria');
    if (ownerMem) return `**${ownerMem}**`;
    return 'Você ainda não me disse seu nome pessoal. Se quiser, diga *"meu nome é..."* e eu guardo para as próximas conversas.';
  }

  if (/(o que voce lembra|minhas memorias|o que sabe sobre)/.test(norm)) {
    if (memories.length === 0) {
      return `Por enquanto ainda não há memórias personalizadas salvas. Você pode me dizer o nome do seu salão, sua cidade, especialidades ou marcas preferidas que eu memorizo automaticamente!`;
    }
    return `### O que eu lembro sobre você e seu salão\n\n${memories.map((m) => `- ${m.factText}`).join('\n')}`;
  }

  // 3. Direct math calculation
  const mathReply = tryEvaluateMathPrompt(userMessage);
  if (mathReply) {
    return mathReply;
  }

  // 4. Salon status / inventory / clients / revenue questions
  if (/(resumo|como esta o salao|faturamento|estoque baixo|quantas clientes|quantos clientes)/.test(norm)) {
    const lowStock = ctx.products.filter((p) => p.quantity <= p.minQuantity);
    const lines = [
      `### Resumo atual do **${displaySalon}**`,
      `- **Clientes cadastradas:** ${ctx.clients.length}`,
      `- **Agendamentos hoje:** ${ctx.todayAppointments.length}`,
      `- **Serviços ativos:** ${ctx.services.filter((s) => s.active).length}`,
    ];
    if (typeof ctx.todayRevenue === 'number') {
      lines.push(`- **Faturamento de hoje:** ${formatCurrency(ctx.todayRevenue)}`);
    }
    if (typeof ctx.monthRevenue === 'number') {
      lines.push(`- **Faturamento do mês:** ${formatCurrency(ctx.monthRevenue)}`);
    }
    if (lowStock.length > 0) {
      lines.push(
        `- **Atenção ao estoque (${lowStock.length} itens baixos):** ${lowStock
          .slice(0, 4)
          .map((p) => `${p.name} (${p.quantity} ${p.unit})`)
          .join(', ')}`
      );
    } else {
      lines.push(`- **Estoque:** sem produtos abaixo do mínimo configurado.`);
    }
    return lines.join('\n');
  }

  // 5. Hair salon specialized topics
  if (/(ph|cuticula|acidificante|alcalino)/.test(norm)) {
    return `### O que é pH capilar e por que ele importa no **${displaySalon}**

O **pH** mede o grau de acidez ou alcalinidade de um produto numa escala de **0 a 14**:

- **pH natural do fio (4,5 a 5,5):** levemente ácido, mantém as cutículas alinhadas, brilho intenso e menor perda de água/pigmentos.
- **pH alcalino (acima de 7,0):** dilata as cutículas para permitir entrada de química (descoloração, coloração permanente, relaxamento). Se não equilibrado depois, o fio fica poroso e opaco.
- **pH ácido / Acidificantes (2,5 a 4,0):** regulam o pH após mechas, coloração ou progressiva, selam cutículas e ajudam a fixar a cor por mais tempo.

**Dica prática:** após qualquer processo alcalino ou tonalização, finalize com máscara ácida ou acidificante antes da escovação.`;
  }

  if (/(preco|precific|calcular.*mecha|valor.*servico|cobrar)/.test(norm)) {
    return `### Como calcular o preço justo de Mechas e Serviços no **${displaySalon}**

Para ter lucro real e não trabalhar no prejuízo, use esta fórmula em 4 etapas:

- **1. Custo exato dos produtos:** some pó descolorante (g), oxidante (ml), tonalizante, plex, tratamento pós-química e descartáveis (papel/touca/luvas).
- **2. Valor da sua hora de cadeira:** divida suas despesas fixas mensais (aluguel, luz, água, sistema, pró-labore) pelas horas úteis do mês. Multiplique pelo tempo real do procedimento (ex.: 4h a 5h).
- **3. Taxas de pagamento:** considere 2% a 5% de maquininha/parcelamento ou descontos.
- **4. Margem de lucro do salão:** adicione **30% a 50%** sobre o custo total para crescimento e reinvestimento.

**Dica no CAPELLI:** você pode montar essa conta exata na aba **Serviços e Cálculos** (calculadora de lucro) ou testar valores rápidos na **Calculadora**.`;
  }

  if (/(instagram|divulg|atrair|marketing|post|reels|stories|legenda)/.test(norm)) {
    return `### Ideias práticas de divulgação no Instagram para o **${displaySalon}**

- **Reels de Transformação (3 segundos iniciais):** comece mostrando o movimento e o brilho final do cabelo antes de mostrar o "antes". Use texto na tela: *"O resultado de uma hidratação + corte estratégico no ${displaySalon}"*.
- **Carrossel Educativo:** *"3 sinais de que seu cabelo precisa de hidratação urgente"* — o último slide convida para agendar avaliação gratuita pelo WhatsApp.
- **Bastidores que geram confiança:** mostre a preparação da mistura personalizada da cliente (sem revelar segredos comerciais) explicando como você protege a saúde do fio.
- **Ação de retorno rápido:** poste nos Stories um *"Horário surpresa da semana"* com pacote **Hidratação + Escova** para preencher janelas vagas da agenda.

**Modelo de legenda pronta:**
*"Brilho espelhado, pontas leves e zero frizz. Cada fio merece cuidado personalizado aqui no ${displaySalon}. Quer garantir seu horário desta semana? Chama no link da bio!"*`;
  }

  if (/(progressiva|pos[\-\s]?progressiva|pos[\-\s]?quimica|alisa|formol|organica)/.test(norm)) {
    return `### Orientações de Cuidados Pós-Progressiva para suas clientes

- **Primeiras lavagens:** oriente usar shampoo suave de **pH equilibrado (sem sulfato agressivo)** para não remover a selagem precocemente.
- **Proteção térmica obrigatória:** antes de qualquer uso de secador, escova rotativa ou prancha, aplicar leave-in com proteção térmica real.
- **Secagem correta:** apenas alinhar os fios com o secador no sentido de cima para baixo já reativa o efeito liso sem precisar passar chapinha em casa toda semana.
- **Cronograma de manutenção:** intercalar **Hidratação** (reposição hídrica) e **Nutrição** (óleos leves nas pontas); evitar reconstrução em excesso nos primeiros 15 dias para o fio não enrijecer.
- **Coloração e tonalização:** aguardar o intervalo técnico seguro (geralmente 10 a 15 dias conforme o ativo utilizado) e sempre fazer teste de mecha.`;
  }

  if (/(coloracao|tonalizacao|mecha|ox|descolor|fundo de clareamento|neutraliz)/.test(norm)) {
    return `### Guia Técnico Rápido — Colorimetria & Tonalização (${displaySalon})

- **Neutralização (Estrela de Oswald):**
  - Fundo **alaranjado** (altura 6–7): neutralize com reflexo **azul / cinza (.1)**.
  - Fundo **amarelo alaranjado** (altura 8): combine **.1 + .2 (cinza + irisado)**.
  - Fundo **amarelo claro** (altura 9–10): neutralize com **violeta / irisado (.2)** ou pérola (.21 / .89 conforme a marca).
- **Escolha da OX:**
  - **6 a 10 vol:** tonalização, depósito de pigmento sem abrir fundo natural.
  - **20 vol:** cobertura de brancos e clareamento de 1 a 2 tons.
  - **30 / 40 vol:** clareamentos maiores em fios saudáveis e resistentes (sempre após teste de mecha).
- **Registro no CAPELLI:** anote gramatura, numeração, OX e tempo de pausa na aba **Coloração / Tonalização** dentro da ficha da cliente para repetir a fórmula com exatidão no retorno.`;
  }

  if (/(cronograma|hidratacao|nutricao|reconstrucao)/.test(norm)) {
    return `### Cronograma Capilar — Como indicar na medida certa

- **Hidratação (água e umectantes):** indicada quando o cabelo está opaco, áspero e sem balanço (ativos: pantenol, babosa, ácido hialurônico, glicerina).
- **Nutrição (lipídios):** indicada para frizz, ressecamento nas pontas e fios embaraçando (ativos: manteiga de karité, óleos vegetais, ceramidas).
- **Reconstrução (proteínas/queratina):** indicada para fios elásticos, quebradiços ou pós-química intensa. Use com intervalo mínimo de 15 dias para evitar rigidez.`;
  }

  // 6. Greeting
  if (/^(oi|ola|bom dia|boa tarde|boa noite|tudo bem|eae|ei)\b/.test(norm) && norm.length < 35) {
    return `Olá! Sou a **EVO AI** do **${displaySalon}**. Posso ajudar com fórmulas de coloração e tonalização, atendimento às clientes, precificação, ideias para Instagram, contas rápidas ou organização do salão.\n\nO que você gostaria de resolver agora?`;
  }

  // 7. Helpful structured general response referencing saved context & memories
  const memHint = salonNameFromMemory ? ` do **${displaySalon}**` : '';
  return `Entendi sua solicitação sobre **"${userMessage.trim()}"**${memHint}.

Como assistente executiva e técnica do salão, aqui vão os próximos passos recomendados:

- **Aplicação prática no salão:** defina o objetivo principal (técnico, atendimento, divulgação ou margem financeira) e padronize na ficha da cliente ou nos serviços do aplicativo para manter histórico completo.
- **Se quiser aprofundar agora:** me diga se prefere uma **resposta passo a passo**, um **texto pronto para enviar no WhatsApp da cliente** ou o **cálculo de custo e margem** — respondo na hora.`;
}

export async function sendLocalEvoMessage(
  conversationId: string,
  userMessage: string,
  ctx: LocalSalonContext,
  onDelta?: (chunk: string) => void
): Promise<{
  conversation: EvoConversation;
  userMessage: EvoMessage;
  assistantMessage: EvoMessage;
  savedMemories: AiMemory[];
}> {
  const store = loadAiStore();
  const now1 = new Date().toISOString();
  let conv = store.conversations.find((c) => c.id === conversationId);

  if (!conv) {
    const autoTitle = userMessage.length > 42 ? `${userMessage.slice(0, 42)}...` : userMessage;
    conv = {
      id: newId(),
      title: autoTitle,
      createdAt: now1,
      updatedAt: now1,
    };
    store.conversations.unshift(conv);
    saveAiStore(store);
  }

  const savedMemories = extractAndSaveLocalMemories(userMessage, conv.id);
  const latestMemories = getLocalMemories();
  const replyText = generateLocalEvoReply(userMessage, latestMemories, savedMemories, ctx);

  // Fast natural streaming simulation (~150ms total)
  if (onDelta) {
    const tokens = replyText.split(/(\s+)/);
    const chunkSize = Math.max(4, Math.ceil(tokens.length / 10));
    for (let i = 0; i < tokens.length; i += chunkSize) {
      const piece = tokens.slice(i, i + chunkSize).join('');
      onDelta(piece);
      await new Promise((r) => setTimeout(r, 12));
    }
  }

  const refreshed = loadAiStore();
  const userMsg: EvoMessage = {
    id: newId(),
    conversationId: conv.id,
    role: 'user',
    content: userMessage,
    createdAt: now1,
  };
  const now2 = new Date(Date.now() + 5).toISOString();
  const aiMsg: EvoMessage = {
    id: newId(),
    conversationId: conv.id,
    role: 'assistant',
    content: replyText,
    createdAt: now2,
  };

  const convMessagesCount = refreshed.messages.filter((m) => m.conversationId === conv!.id).length;
  const updatedTitle =
    convMessagesCount === 0 && conv.title === 'Nova conversa'
      ? userMessage.length > 42
        ? `${userMessage.slice(0, 42)}...`
        : userMessage
      : conv.title;

  const updatedConv: EvoConversation = {
    ...conv,
    title: updatedTitle,
    updatedAt: now2,
  };

  refreshed.conversations = [
    updatedConv,
    ...refreshed.conversations.filter((c) => c.id !== updatedConv.id),
  ];
  refreshed.messages.push(userMsg, aiMsg);
  saveAiStore(refreshed);

  return {
    conversation: updatedConv,
    userMessage: userMsg,
    assistantMessage: aiMsg,
    savedMemories,
  };
}

// ==========================================
// AGENDA INTELIGENTE (REAL DATA + LOCAL BRAIN)
// ==========================================

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function fromMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function computeFreeIntervalsForDate(
  dateStr: string,
  minDuration: number,
  appointments: Appointment[],
  businessHours: BusinessHours
): {
  isOpen: boolean;
  intervals: Array<{ startTime: string; endTime: string; durationMinutes: number; suggestedStarts: string[] }>;
} {
  if (businessHours.daysOffDates?.includes(dateStr)) {
    return { isOpen: false, intervals: [] };
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
  const dayCfg = businessHours[dow];
  if (!dayCfg || !dayCfg.open) {
    return { isOpen: false, intervals: [] };
  }

  const openMin = toMinutes(dayCfg.start);
  const closeMin = toMinutes(dayCfg.end);
  if (closeMin <= openMin) return { isOpen: false, intervals: [] };

  const blocked: Array<[number, number]> = [];
  if (dayCfg.breakStart && dayCfg.breakEnd) {
    const bs = toMinutes(dayCfg.breakStart);
    const be = toMinutes(dayCfg.breakEnd);
    if (be > bs) blocked.push([bs, be]);
  }

  for (const a of appointments) {
    if (a.date !== dateStr) continue;
    if (a.status === 'Cancelado' || a.status === 'Não compareceu') continue;
    blocked.push([toMinutes(a.startTime), toMinutes(a.endTime)]);
  }

  blocked.sort((a, b) => a[0] - b[0]);

  let cursor = openMin;
  const freeRaw: Array<[number, number]> = [];
  for (const [bStart, bEnd] of blocked) {
    if (bStart > cursor) {
      freeRaw.push([cursor, Math.min(bStart, closeMin)]);
    }
    if (bEnd > cursor) cursor = Math.max(cursor, bEnd);
  }
  if (cursor < closeMin) {
    freeRaw.push([cursor, closeMin]);
  }

  const today = getTodayIsoDate();
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const intervals = freeRaw
    .map(([s, e]) => {
      const startAdj = dateStr === today ? Math.max(s, Math.ceil(nowMin / 15) * 15) : s;
      return [startAdj, e] as [number, number];
    })
    .filter(([s, e]) => e - s >= minDuration)
    .map(([s, e]) => {
      const suggestedStarts: string[] = [];
      for (let t = s; t + minDuration <= e && suggestedStarts.length < 6; t += 30) {
        suggestedStarts.push(fromMinutes(t));
      }
      return {
        startTime: fromMinutes(s),
        endTime: fromMinutes(e),
        durationMinutes: e - s,
        suggestedStarts,
      };
    });

  return { isOpen: true, intervals };
}

function parseTargetDateFromQuery(norm: string, today: string): string | null {
  if (/\bdepois de amanha\b/.test(norm)) return addDaysIso(today, 2);
  if (/\bamanha\b/.test(norm)) return addDaysIso(today, 1);
  if (/\bhoje\b/.test(norm)) return today;

  // DD/MM or DD/MM/YYYY
  const brMatch = norm.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]);
    let year = brMatch[3] ? Number(brMatch[3]) : Number(today.slice(0, 4));
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Weekday names
  const weekdayMap: Array<[RegExp, number]> = [
    [/\bdomingo\b/, 0],
    [/\bsegunda(?:-feira)?\b/, 1],
    [/\bterca(?:-feira)?\b/, 2],
    [/\bquarta(?:-feira)?\b/, 3],
    [/\bquinta(?:-feira)?\b/, 4],
    [/\bsexta(?:-feira)?\b/, 5],
    [/\bsabado\b/, 6],
  ];
  for (const [rx, targetDow] of weekdayMap) {
    if (rx.test(norm)) {
      const [y, m, d] = today.split('-').map(Number);
      const curDow = new Date(y, m - 1, d).getDay();
      let delta = (targetDow - curDow + 7) % 7;
      if (delta === 0) delta = 7;
      return addDaysIso(today, delta);
    }
  }

  return null;
}

function parseRequiredDuration(norm: string): number {
  if (/\b(duas horas|2 horas|2h)\b/.test(norm)) return 120;
  if (/\b(tres horas|3 horas|3h)\b/.test(norm)) return 180;
  if (/\b(1h30|uma hora e meia|90 min)\b/.test(norm)) return 90;
  if (/\b(uma hora|1 hora|1h|60 min)\b/.test(norm)) return 60;
  const minMatch = norm.match(/(\d+)\s*min/);
  if (minMatch) return Math.max(15, Number(minMatch[1]));
  const hourMatch = norm.match(/(\d+)\s*h/);
  if (hourMatch) return Math.max(30, Number(hourMatch[1]) * 60);
  return 30;
}

export function getLocalAgendaMessages(): AgendaAiMessage[] {
  const store = loadAiStore();
  return [...store.agendaMessages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function clearLocalAgendaMessages(): void {
  const store = loadAiStore();
  store.agendaMessages = [];
  saveAiStore(store);
}

export function markLocalAgendaActionConfirmed(messageId: string): void {
  const store = loadAiStore();
  store.agendaMessages = store.agendaMessages.map((m) =>
    m.id === messageId ? { ...m, actionConfirmed: true } : m
  );
  saveAiStore(store);
}

export function runLocalAgendaChat(
  userMessage: string,
  data: {
    appointments: Appointment[];
    clients: Client[];
    services: Service[];
    settings: SalonSettings;
  }
): { userMessage: AgendaAiMessage; assistantMessage: AgendaAiMessage } {
  const norm = normalizeText(userMessage);
  const today = getTodayIsoDate();
  const minDuration = parseRequiredDuration(norm);
  const targetDate = parseTargetDateFromQuery(norm, today);

  let reply = '';
  let proposedAction: AgendaProposedAction | null = null;

  // Check if user asks to create / schedule for a real client
  const wantsBook = /\b(agendar|marcar|encaixar|reservar)\b/.test(norm) && !/\b(existe algum|tem algum|quais|encontre)\b/.test(norm);
  const matchedClient = data.clients.find((c) => norm.includes(normalizeText(c.fullName)));
  const matchedService = data.services.find((s) => norm.includes(normalizeText(s.name)));
  const timeMatch = userMessage.match(/\b([01]?\d|2[0-3])[:h]([0-5]\d)?\b/i);

  if (wantsBook && matchedClient && targetDate && timeMatch) {
    const hh = String(Number(timeMatch[1])).padStart(2, '0');
    const mm = timeMatch[2] ? timeMatch[2] : '00';
    const startTime = `${hh}:${mm}`;
    const duration = matchedService ? matchedService.durationMinutes : Math.max(30, minDuration);
    const serviceName = matchedService ? matchedService.name : 'Atendimento';

    const avail = computeFreeIntervalsForDate(targetDate, duration, data.appointments, data.settings.businessHours);
    const reqStart = toMinutes(startTime);
    const reqEnd = reqStart + duration;
    const fits =
      avail.isOpen &&
      avail.intervals.some((iv) => toMinutes(iv.startTime) <= reqStart && toMinutes(iv.endTime) >= reqEnd);

    if (fits) {
      proposedAction = {
        action: 'create',
        summary: `Agendar ${matchedClient.fullName} para ${serviceName} em ${formatDateBr(targetDate)} às ${startTime} (${duration} min).`,
        clientId: matchedClient.id,
        clientName: matchedClient.fullName,
        serviceId: matchedService?.id,
        serviceName,
        date: targetDate,
        startTime,
        durationMinutes: duration,
      };
      reply = `Encontrei disponibilidade sem conflitos para **${matchedClient.fullName}** em **${formatDateBr(targetDate)}** às **${startTime}** (${serviceName}, ${duration} min).\n\nClique em **Confirmar alteração** abaixo para gravar na agenda.`;
    } else {
      const suggestions = avail.intervals
        .slice(0, 3)
        .map((iv) => `${iv.startTime}–${iv.endTime}`)
        .join(', ');
      reply = avail.isOpen
        ? `O horário **${startTime}** em **${formatDateBr(targetDate)}** não comporta **${duration} min** sem conflito ou pausa.${suggestions ? ` Janelas livres no dia: **${suggestions}**.` : ' Não há janelas livres suficientes neste dia.'}`
        : `O salão está fechado ou em folga em **${formatDateBr(targetDate)}**.`;
    }
  } else if (/\b(ocupado|movimentad|semana)\b/.test(norm) && !targetDate) {
    // Busiest / emptiest days in next 7 days
    const summary: Array<{ date: string; weekday: string; count: number; freeMin: number; isOpen: boolean }> = [];
    for (let i = 0; i < 7; i++) {
      const dStr = addDaysIso(today, i);
      const dayAppts = data.appointments.filter(
        (a) => a.date === dStr && a.status !== 'Cancelado' && a.status !== 'Não compareceu'
      );
      const avail = computeFreeIntervalsForDate(dStr, 30, data.appointments, data.settings.businessHours);
      const freeMin = avail.intervals.reduce((s, iv) => s + iv.durationMinutes, 0);
      summary.push({
        date: dStr,
        weekday: getWeekdayName(dStr),
        count: dayAppts.length,
        freeMin,
        isOpen: avail.isOpen,
      });
    }
    const openDays = summary.filter((d) => d.isOpen);
    const ranked = [...openDays].sort((a, b) => b.count - a.count || a.freeMin - b.freeMin);
    reply =
      openDays.length === 0
        ? 'Nenhum dos próximos 7 dias está configurado como aberto no expediente.'
        : `Resumo dos próximos 7 dias (do mais ocupado ao mais livre):\n\n${ranked
            .map(
              (d) =>
                `- **${d.weekday} (${formatDateBr(d.date)}):** ${d.count} atendimento(s) · ${Math.floor(d.freeMin / 60)}h${String(d.freeMin % 60).padStart(2, '0')} livres`
            )
            .join('\n')}`;
  } else if (/\bproximo horario\b|\bquando tenho vaga\b/.test(norm)) {
    let foundMsg = '';
    for (let i = 0; i < 14; i++) {
      const dStr = addDaysIso(today, i);
      const avail = computeFreeIntervalsForDate(dStr, minDuration, data.appointments, data.settings.businessHours);
      if (avail.isOpen && avail.intervals.length > 0) {
        const first = avail.intervals[0];
        foundMsg = `O próximo horário disponível é em **${getWeekdayName(dStr)}, ${formatDateBr(dStr)}**, a partir das **${first.startTime}** (janela livre até **${first.endTime}**, ${first.durationMinutes} min).`;
        break;
      }
    }
    reply = foundMsg || 'Não encontrei horários disponíveis nos próximos 14 dias dentro do expediente configurado.';
  } else if (matchedClient && !/\b(livre|disponivel|vago)\b/.test(norm)) {
    const clientAppts = data.appointments
      .filter((a) => a.clientId === matchedClient.id && a.date >= today && a.status !== 'Cancelado')
      .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
    reply =
      clientAppts.length === 0
        ? `**${matchedClient.fullName}** não possui agendamentos futuros ativos no momento.`
        : `Agendamentos futuros de **${matchedClient.fullName}**:\n\n${clientAppts
            .map((a) => `- **${formatDateBr(a.date)}** das **${a.startTime} às ${a.endTime}** — ${a.serviceName} (${a.status})`)
            .join('\n')}`;
  } else if (/\b(compromisso|agendamento|marcado|agenda)\b/.test(norm) && !/\b(livre|disponivel|vago|espaco|encaix)\b/.test(norm)) {
    const dStr = targetDate || today;
    const dayAppts = data.appointments
      .filter((a) => a.date === dStr && a.status !== 'Cancelado')
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    reply =
      dayAppts.length === 0
        ? `Você não tem compromissos ativos para **${getWeekdayName(dStr)} (${formatDateBr(dStr)})**.`
        : `Compromissos de **${getWeekdayName(dStr)} (${formatDateBr(dStr)})** (${dayAppts.length}):\n\n${dayAppts
            .map((a) => `- **${a.startTime}–${a.endTime}** · ${a.clientName} (${a.serviceName}) — *${a.status}*`)
            .join('\n')}`;
  } else {
    // Availability / free slots query (default for "livre", "disponível", "encaixe", "tarde", "2 horas", etc.)
    const dStr = targetDate || today;
    const avail = computeFreeIntervalsForDate(dStr, minDuration, data.appointments, data.settings.businessHours);
    if (!avail.isOpen) {
      reply = `O salão está marcado como fechado ou de folga em **${getWeekdayName(dStr)} (${formatDateBr(dStr)})**.`;
    } else {
      let intervals = avail.intervals;
      let periodLabel = '';
      if (/\bmanha\b/.test(norm)) {
        periodLabel = ' no período da **manhã**';
        intervals = intervals.filter((iv) => toMinutes(iv.startTime) < 12 * 60);
      } else if (/\btarde\b/.test(norm)) {
        periodLabel = ' no período da **tarde**';
        intervals = intervals.filter((iv) => toMinutes(iv.endTime) > 12 * 60);
      } else if (/\bnoite\b/.test(norm)) {
        periodLabel = ' à **noite**';
        intervals = intervals.filter((iv) => toMinutes(iv.endTime) >= 18 * 60);
      }

      if (intervals.length === 0) {
        reply = `Não há horários livres com pelo menos **${minDuration} min** em **${getWeekdayName(dStr)} (${formatDateBr(dStr)})**${periodLabel}.`;
      } else {
        reply = `Horários livres em **${getWeekdayName(dStr)} (${formatDateBr(dStr)})**${periodLabel} (mín. ${minDuration} min):\n\n${intervals
          .map((iv) => `- **${iv.startTime} às ${iv.endTime}** (${iv.durationMinutes} min disponíveis)`)
          .join('\n')}`;
      }
    }
  }

  const store = loadAiStore();
  const ts1 = new Date().toISOString();
  const ts2 = new Date(Date.now() + 5).toISOString();

  const uMsg: AgendaAiMessage = {
    id: newId(),
    role: 'user',
    content: userMessage,
    proposedAction: null,
    actionConfirmed: false,
    createdAt: ts1,
  };
  const aMsg: AgendaAiMessage = {
    id: newId(),
    role: 'assistant',
    content: reply,
    proposedAction,
    actionConfirmed: false,
    createdAt: ts2,
  };

  store.agendaMessages.push(uMsg, aMsg);
  saveAiStore(store);

  return { userMessage: uMsg, assistantMessage: aMsg };
}
