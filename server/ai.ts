import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { db, getAiMemories, getSalonSettings } from './db.ts';
import { addDaysToDateStr, getFreeIntervalsForDate, getTodayDateStr } from './scheduleUtils.ts';
import type { AgendaProposedAction } from '../src/types.ts';

export type ThinkingDepth = 'low' | 'medium' | 'high';

let cachedClient: { key: string; client: GoogleGenAI } | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'A chave da IA (GEMINI_API_KEY) não está configurada no painel Secrets do servidor.'
    );
  }
  if (!cachedClient || cachedClient.key !== apiKey) {
    cachedClient = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      }),
    };
  }
  return cachedClient.client;
}

function formatFriendlyAiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err ?? 'Erro desconhecido na IA.');
  const upper = raw.toUpperCase();
  if (upper.includes('GEMINI_API_KEY')) {
    return err instanceof Error ? err : new Error(raw);
  }
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return new Error('Chave da IA inválida ou sem permissão. Verifique GEMINI_API_KEY em Settings > Secrets.');
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return new Error('Limite temporário de solicitações da IA atingido. Tente novamente em alguns segundos.');
  }
  if (upper.includes('TIMEOUT') || upper.includes('ABORT') || upper.includes('ECONNRESET')) {
    return new Error('A conexão com a IA demorou mais que o esperado. Tente enviar novamente.');
  }
  return new Error(raw || 'Não foi possível concluir a resposta da IA.');
}

function isRetryableError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toUpperCase();
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('FETCH FAILED')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === maxAttempts - 1 || !isRetryableError(err)) {
        throw formatFriendlyAiError(err);
      }
      const delayMs = 150 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw formatFriendlyAiError(lastErr);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('TIMEOUT_EXCEEDED')), ms)
    ),
  ]);
}

function buildMemoryPromptBlock(): string {
  const memories = getAiMemories(100);
  if (memories.length === 0) return '';
  const lines = memories.map((m) => {
    const dateBr = m.updatedAt.slice(0, 10).split('-').reverse().join('/');
    return `- [${m.category}] ${m.factText} (registrado em ${dateBr})`;
  });
  return `\nMEMÓRIA DE LONGO PRAZO DO USUÁRIO (fatos permanentes ensinados ao longo do tempo — SEMPRE respeite e priorize estas memórias acima de qualquer valor padrão do sistema, mesmo após meses ou anos em novas conversas):\n${lines.join('\n')}\n`;
}

export async function extractAndPersistMemories(
  userMessage: string,
  sourceConversationId?: string
): Promise<number> {
  const trimmed = userMessage.trim();
  if (trimmed.length < 8) return 0;

  try {
    const ai = getAiClient();
    const existing = getAiMemories(50);
    const existingSummary = existing.map((m) => `${m.factKey}: ${m.factText}`).join('\n');

    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: `Você é um extrator de memória de longo prazo para a assistente de um salão de beleza.
Analise APENAS a mensagem atual da usuária e identifique se ela informou algum fato duradouro que valha lembrar meses ou anos depois (exemplos: nome do salão como "Studio Meraki", nome dela, cidade/bairro, especialidades, marcas preferidas, regras de preço, metas, preferências de resposta ou informações pessoais/profissionais permanentes) OU se ela pediu explicitamente para esquecer algum fato.
Não salve perguntas comuns, saudações ou dúvidas passageiras.
Use chaves snake_case consistentes (ex: nome_salao, nome_proprietaria, cidade_salao, especialidade_principal) reutilizando chaves existentes quando for uma atualização do mesmo assunto.

Memórias já existentes:
${existingSummary || '(nenhuma)'}`,
        input: trimmed,
        generation_config: { thinking_level: 'minimal' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              factsToSave: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    factKey: { type: 'string', description: 'Chave curta em snake_case sem acentos' },
                    factText: { type: 'string', description: 'Frase completa e clara em português descrevendo o fato' },
                    category: {
                      type: 'string',
                      enum: ['salao', 'proprietaria', 'preferencia', 'negocio', 'geral'],
                    },
                  },
                  required: ['factKey', 'factText', 'category'],
                },
              },
              forgetKeys: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['factsToSave', 'forgetKeys'],
          },
        },
      }),
      6000
    );

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as {
      factsToSave?: Array<{ factKey?: string; factText?: string; category?: string }>;
      forgetKeys?: string[];
    };

    let changed = 0;
    const now = new Date().toISOString();

    if (Array.isArray(parsed.forgetKeys)) {
      const delStmt = db.prepare('DELETE FROM ai_memories WHERE fact_key = ?');
      for (const k of parsed.forgetKeys) {
        const norm = String(k || '')
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .slice(0, 64);
        if (norm) {
          const info = delStmt.run(norm);
          if (info.changes > 0) changed += 1;
        }
      }
    }

    if (Array.isArray(parsed.factsToSave)) {
      const upsertStmt = db.prepare(
        `INSERT INTO ai_memories (id, fact_key, fact_text, category, source_conversation_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(fact_key) DO UPDATE SET
           fact_text = excluded.fact_text,
           category = excluded.category,
           source_conversation_id = excluded.source_conversation_id,
           updated_at = excluded.updated_at`
      );

      for (const item of parsed.factsToSave) {
        const normKey = String(item.factKey || '')
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 64);
        const text = String(item.factText || '').trim().slice(0, 500);
        const cat = ['salao', 'proprietaria', 'preferencia', 'negocio', 'geral'].includes(
          String(item.category)
        )
          ? String(item.category)
          : 'geral';
        if (!normKey || !text) continue;
        upsertStmt.run(
          crypto.randomUUID(),
          normKey,
          text,
          cat,
          sourceConversationId || null,
          now,
          now
        );
        changed += 1;
      }
    }

    return changed;
  } catch {
    return 0;
  }
}

function buildAgendaRealContext() {
  const today = getTodayDateStr();
  const startWindow = addDaysToDateStr(today, -1);
  const endWindow = addDaysToDateStr(today, 14);
  const settings = getSalonSettings();

  const appointments = db
    .prepare(
      `SELECT a.id, a.client_id, c.full_name as client_name,
              a.service_id, a.service_name, a.date, a.start_time, a.end_time,
              a.duration_minutes, a.status
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.date >= ? AND a.date <= ?
       ORDER BY a.date ASC, a.start_time ASC`
    )
    .all(startWindow, endWindow) as Record<string, unknown>[];

  const clients = db
    .prepare('SELECT id, full_name, phone FROM clients ORDER BY full_name ASC LIMIT 120')
    .all() as Record<string, unknown>[];

  const services = db
    .prepare('SELECT id, name, duration_minutes, price FROM services WHERE active = 1 ORDER BY name ASC LIMIT 60')
    .all() as Record<string, unknown>[];

  const availabilityNext10Days: Array<{
    date: string;
    weekday: string;
    isOpen: boolean;
    free: Array<{ start: string; end: string; min: number }>;
    bookedCount: number;
  }> = [];

  const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  for (let i = 0; i < 10; i++) {
    const dStr = addDaysToDateStr(today, i);
    const [yy, mm, dd] = dStr.split('-').map(Number);
    const dt = new Date(yy, mm - 1, dd);
    const avail = getFreeIntervalsForDate(dStr, 30);
    const dayAppts = appointments.filter(
      (a) => String(a.date) === dStr && a.status !== 'Cancelado' && a.status !== 'Não compareceu'
    );
    availabilityNext10Days.push({
      date: dStr,
      weekday: weekdays[dt.getDay()],
      isOpen: avail.isOpen,
      free: avail.intervals.map((iv) => ({
        start: iv.startTime,
        end: iv.endTime,
        min: iv.durationMinutes,
      })),
      bookedCount: dayAppts.length,
    });
  }

  return {
    today,
    nowLocal: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    salonName: settings.salonName,
    services,
    clients,
    appointments,
    availabilityNext10Days,
  };
}

export async function runAgendaInteligente(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<{ reply: string; proposedAction: AgendaProposedAction | null }> {
  const ai = getAiClient();
  const context = buildAgendaRealContext();
  const memoryBlock = buildMemoryPromptBlock();

  const systemInstruction = `Você é a Agenda Inteligente do salão ${context.salonName}. Trabalhe EXCLUSIVAMENTE com os dados reais JSON abaixo.
Regras:
1. NUNCA invente horários livres, agendamentos ou clientes. Use apenas availabilityNext10Days.free, appointments, clients e services.
2. Nunca crie sobreposição; respeite duration_minutes.
3. Para criar/reagendar/cancelar/mudar status: preencha proposedAction com IDs reais e peça confirmação antes de afirmar que foi salvo.
4. Responda em português do Brasil direto, elegante e preciso (datas DD/MM/AAAA e horários exatos).
${memoryBlock}
DADOS REAIS:
${JSON.stringify(context)}`;

  const recentHistory = history.slice(-6).map((m) =>
    m.role === 'user'
      ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.content }] }
      : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.content }] }
  );

  const interaction = await withRetry(() =>
    withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: [
          ...recentHistory,
          { type: 'user_input', content: [{ type: 'text', text: userMessage }] },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description: 'Resposta clara baseada exclusivamente nos dados reais da agenda.',
              },
              hasProposedAction: {
                type: 'boolean',
                description: 'true somente quando houver alteração de agendamento aguardando confirmação.',
              },
              proposedAction: {
                type: 'object',
                properties: {
                  action: {
                    type: 'string',
                    enum: ['create', 'reschedule', 'cancel', 'update_status'],
                  },
                  summary: { type: 'string' },
                  appointmentId: { type: 'string' },
                  clientId: { type: 'string' },
                  clientName: { type: 'string' },
                  serviceId: { type: 'string' },
                  serviceName: { type: 'string' },
                  date: { type: 'string', description: 'YYYY-MM-DD' },
                  startTime: { type: 'string', description: 'HH:MM' },
                  durationMinutes: { type: 'integer' },
                  status: {
                    type: 'string',
                    enum: ['Confirmado', 'Aguardando confirmação', 'Concluído', 'Cancelado', 'Não compareceu'],
                  },
                  notes: { type: 'string' },
                },
                required: ['action', 'summary'],
              },
            },
            required: ['reply', 'hasProposedAction'],
          },
        },
      }),
      15000
    )
  );

  const rawText = interaction.output_text?.trim() ?? '{}';
  let parsed: {
    reply?: string;
    hasProposedAction?: boolean;
    proposedAction?: AgendaProposedAction;
  } = {};
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      reply: rawText || 'Não consegui interpretar a consulta da Agenda Inteligente.',
      proposedAction: null,
    };
  }

  return {
    reply: parsed.reply || 'Consulta concluída.',
    proposedAction: parsed.hasProposedAction && parsed.proposedAction ? parsed.proposedAction : null,
  };
}

function buildEvoSystemInstruction(salonName: string, evoAiTone: string): string {
  const memoryBlock = buildMemoryPromptBlock();
  return `Você é a EVO AI, inteligência artificial de alto nível com memória permanente integrada ao sistema ${salonName}.
Tom preferido: ${evoAiTone || 'Profissional, acolhedora e objetiva'}.
${memoryBlock}
Especialidades:
1. Salão de beleza e gestão: colorimetria, cortes, hidratação, reconstrução, química capilar, atendimento, precificação, finanças e marketing para salão.
2. Conhecimento geral avançado: tecnologia, matemática, ciências, redação, estudos, saúde/bem-estar (informativo, recomendando médico quando pertinente) e tarefas do dia a dia.

Estilo de resposta:
- Se houver informação na MEMÓRIA DE LONGO PRAZO (como o nome do salão, preferências ou fatos ensinados antes), use e responda diretamente com base nessa memória, mesmo em novas conversas meses ou anos depois.
- Seja extremamente inteligente, precisa, prática e direta ao ponto.
- Comece imediatamente entregando valor útil sem enrolação.
- Formate com listas ou **negrito** leve apenas onde melhora a leitura.
- Se algo for incerto e não estiver na memória, seja honesta sem inventar fatos. Responda em português do Brasil.`;
}

function mapEvoSteps(history: Array<{ role: 'user' | 'assistant'; content: string }>, userMessage: string) {
  const conversationSteps = history.slice(-14).map((m) =>
    m.role === 'user'
      ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.content }] }
      : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.content }] }
  );
  return [
    ...conversationSteps,
    { type: 'user_input' as const, content: [{ type: 'text' as const, text: userMessage }] },
  ];
}

function resolveEvoModelAndLevel(thinkingLevel: ThinkingDepth): {
  model: string;
  level: 'minimal' | 'low' | 'medium' | 'high';
} {
  if (thinkingLevel === 'high') {
    return { model: 'gemini-3.5-flash-lite', level: 'high' };
  }
  if (thinkingLevel === 'medium') {
    return { model: 'gemini-3.5-flash-lite', level: 'medium' };
  }
  return { model: 'gemini-3.5-flash-lite', level: 'low' };
}

export async function runEvoAi(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  thinkingLevel: ThinkingDepth = 'low'
): Promise<string> {
  const ai = getAiClient();
  const settings = getSalonSettings();
  const { model, level } = resolveEvoModelAndLevel(thinkingLevel);

  const interaction = await withRetry(() =>
    withTimeout(
      ai.interactions.create({
        model,
        system_instruction: buildEvoSystemInstruction(settings.salonName, settings.evoAiTone),
        input: mapEvoSteps(history, userMessage),
        generation_config: { thinking_level: level },
        store: false,
      }),
      20000
    )
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('A EVO AI não retornou conteúdo para esta solicitação.');
  }
  return text;
}

export async function runEvoAiStream(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  onDelta: (chunk: string) => void,
  thinkingLevel: ThinkingDepth = 'low'
): Promise<string> {
  const ai = getAiClient();
  const settings = getSalonSettings();
  const { model, level } = resolveEvoModelAndLevel(thinkingLevel);

  const stream = await withRetry(() =>
    withTimeout(
      ai.interactions.create({
        model,
        system_instruction: buildEvoSystemInstruction(settings.salonName, settings.evoAiTone),
        input: mapEvoSteps(history, userMessage),
        generation_config: { thinking_level: level },
        stream: true,
        store: false,
      }),
      20000
    )
  );

  let fullText = '';
  try {
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        onDelta(event.delta.text);
      }
    }
  } catch (err) {
    throw formatFriendlyAiError(err);
  }

  const trimmed = fullText.trim();
  if (!trimmed) {
    throw new Error('A EVO AI não retornou conteúdo para esta solicitação.');
  }
  return trimmed;
}
