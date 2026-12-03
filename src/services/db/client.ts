import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Variáveis de ambiente configuradas no .env
const supabaseUrl: string = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey: string = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = (): boolean => {
  return (
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    !supabaseUrl.includes('exemplo-seu-projeto') &&
    !supabaseAnonKey.includes('exemplo-anon-key')
  );
};

// Cliente Supabase utilizando EXCLUSIVAMENTE a chave pública anon
export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  }
);

/**
 * Remove caracteres de controle da sintaxe PostgREST (`,`, `(`, `)`, `.`, `*`, `%`, aspas, barra invertida)
 * para evitar quebra ou injeção de operadores em filtros `.or()`.
 */
export function sanitizarTermoPostgrest(termo: string): string {
  if (!termo) return '';
  return termo
    .trim()
    .replace(/[,().*%\\'"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type TipoErroSupabase =
  | 'pausado_ou_rede'
  | 'permissao'
  | 'nao_encontrado'
  | 'desconhecido';

export interface ErroSupabaseClassificado {
  tipo: TipoErroSupabase;
  mensagemAmigavel: string;
}

export interface StatusSaudeSupabase {
  ok: boolean;
  modo: 'supabase' | 'local';
  latenciaMs?: number;
  motivo?: string;
}

const MENSAGEM_PAUSADO_OU_REDE =
  'O banco de dados Supabase está pausado ou acordando. Aguarde alguns segundos e clique em Tentar novamente.';

const MENSAGEM_PERMISSAO =
  'Permissão negada ou sessão expirada ao acessar o banco de dados. Faça login novamente.';

const MENSAGEM_NAO_ENCONTRADO =
  'O registro solicitado não foi encontrado no banco de dados.';

const MENSAGEM_DESCONHECIDO =
  'Não foi possível completar a comunicação com o banco de dados. Tente novamente em instantes.';

function extrairDetalhesErro(err: unknown): {
  status?: number;
  code: string;
  texto: string;
} {
  if (err == null) {
    return { code: '', texto: '' };
  }

  if (typeof err === 'string') {
    return { code: '', texto: err };
  }

  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const statusRaw = obj.status ?? obj.statusCode;
    const status =
      typeof statusRaw === 'number'
        ? statusRaw
        : typeof statusRaw === 'string' && /^\d+$/.test(statusRaw)
          ? Number(statusRaw)
          : undefined;

    const code = typeof obj.code === 'string' ? obj.code : '';
    const partes = [
      obj.name,
      obj.message,
      obj.details,
      obj.hint,
      obj.error_description,
      obj.error,
      obj.statusText
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

    return {
      status,
      code,
      texto: partes.join(' | ')
    };
  }

  return { code: '', texto: String(err) };
}

/**
 * Classifica erros retornados pelo cliente Supabase, Fetch ou rede em categorias
 * amigáveis para a interface (diferenciando projeto pausado/offline de erros reais).
 */
export function classificarErroSupabase(err: unknown): ErroSupabaseClassificado {
  const { status, code, texto } = extrairDetalhesErro(err);
  const textoLower = texto.toLowerCase();
  const codeUpper = code.toUpperCase();

  // 1. Erros de rede, gateway, timeout ou projeto Supabase pausado/acordando
  const isHttpServidorOuGateway =
    status !== undefined && (status === 0 || (status >= 500 && status <= 599));

  const codigosRedeOuPausado = new Set([
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'ENOTFOUND',
    'EAI_AGAIN',
    'ERR_NETWORK',
    'ERR_CONNECTION',
    'ABORT_ERR',
    'PGRST000',
    '57P01',
    '57P03'
  ]);

  const padraoPausadoOuRede =
    /failed to fetch|network\s*error|network\s*request\s*failed|load failed|fetch failed|err_network|err_connection|err_internet_disconnected|timeout|timed out|aborterror|timeouterror|econnrefused|econnreset|etimedout|enotfound|project is paused|project paused|database is paused|inactive project|\bpaused\b|\bpausado\b|service unavailable|bad gateway|gateway timeout|connection refused|could not connect|\b(540|502|503|504|520|521|522|523|524)\b/;

  if (
    isHttpServidorOuGateway ||
    codigosRedeOuPausado.has(codeUpper) ||
    padraoPausadoOuRede.test(textoLower)
  ) {
    return {
      tipo: 'pausado_ou_rede',
      mensagemAmigavel: MENSAGEM_PAUSADO_OU_REDE
    };
  }

  // 2. Erros de permissão / autenticação / RLS
  if (
    status === 401 ||
    status === 403 ||
    codeUpper === '42501' ||
    codeUpper === 'PGRST301' ||
    codeUpper === 'PGRST302' ||
    /permission denied|row-level security|\brls\b|unauthorized|forbidden|invalid api key|jwt|not allowed|acesso negado/.test(
      textoLower
    )
  ) {
    return {
      tipo: 'permissao',
      mensagemAmigavel: MENSAGEM_PERMISSAO
    };
  }

  // 3. Registro não encontrado
  if (
    status === 404 ||
    codeUpper === 'PGRST116' ||
    /not found|nao encontrado|não encontrado|no rows/.test(textoLower)
  ) {
    return {
      tipo: 'nao_encontrado',
      mensagemAmigavel: MENSAGEM_NAO_ENCONTRADO
    };
  }

  return {
    tipo: 'desconhecido',
    mensagemAmigavel: MENSAGEM_DESCONHECIDO
  };
}

/**
 * Executa um ping leve ao Supabase no navegador para verificar se o banco está acordado
 * e respondendo. Retorna modo 'local' quando não há credenciais configuradas.
 */
export async function verificarSaudeSupabase(
  timeoutMs = 8000
): Promise<StatusSaudeSupabase> {
  if (!isSupabaseConfigured()) {
    return { ok: true, modo: 'local' };
  }

  const inicio = Date.now();
  let timerId: ReturnType<typeof setTimeout> | undefined;

  try {
    const pingPromise = (async () => {
      const { error } = await supabase.from('estadias').select('id').limit(1);
      if (!error) return null;

      const classificado = classificarErroSupabase(error);
      if (classificado.tipo === 'permissao') {
        const { error: rpcError } = await supabase.rpc('obter_estadia', {
          p_codigo: '__keepalive__'
        });
        if (!rpcError) return null;
        return rpcError;
      }

      return error;
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = setTimeout(() => {
        reject(new Error('Tempo limite excedido (timeout) ao verificar Supabase.'));
      }, timeoutMs);
    });

    const erro = await Promise.race([pingPromise, timeoutPromise]);
    const latenciaMs = Math.max(0, Date.now() - inicio);

    if (erro) {
      const { mensagemAmigavel } = classificarErroSupabase(erro);
      return {
        ok: false,
        modo: 'supabase',
        latenciaMs,
        motivo: mensagemAmigavel
      };
    }

    return {
      ok: true,
      modo: 'supabase',
      latenciaMs
    };
  } catch (err) {
    const latenciaMs = Math.max(0, Date.now() - inicio);
    const { mensagemAmigavel } = classificarErroSupabase(err);
    return {
      ok: false,
      modo: 'supabase',
      latenciaMs,
      motivo: mensagemAmigavel
    };
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Executa uma operação de leitura/RPC com retry curto automático quando o erro indicar
 * banco pausado, acordando ou falha transitória de rede.
 */
export async function comRetrySupabase<T>(
  operacao: () => Promise<T>,
  { tentativas = 2, atrasoMs = 700 }: { tentativas?: number; atrasoMs?: number } = {}
): Promise<T> {
  let ultimoErro: unknown;
  const totalTentativas = Math.max(1, tentativas);

  for (let tentativa = 1; tentativa <= totalTentativas; tentativa++) {
    try {
      return await operacao();
    } catch (err) {
      ultimoErro = err;
      const { tipo } = classificarErroSupabase(err);
      if (tipo !== 'pausado_ou_rede' || tentativa >= totalTentativas) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, atrasoMs * tentativa));
    }
  }

  throw ultimoErro;
}
