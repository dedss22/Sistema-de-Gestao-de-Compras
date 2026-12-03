import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classificarErroSupabase, comRetrySupabase } from '../services/db/client';

describe('resiliência Supabase (client e serviços)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  describe('classificarErroSupabase', () => {
    it('classifica erros de rede e fetch como pausado_ou_rede', () => {
      const casos: unknown[] = [
        new TypeError('Failed to fetch'),
        new Error('NetworkError when attempting to fetch resource.'),
        { message: 'Load failed' },
        { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' },
        'fetch failed'
      ];

      for (const erro of casos) {
        const res = classificarErroSupabase(erro);
        expect(res.tipo).toBe('pausado_ou_rede');
        expect(res.mensagemAmigavel.toLowerCase()).toContain('supabase');
        expect(res.mensagemAmigavel.toLowerCase()).toContain('tentar novamente');
      }
    });

    it('classifica códigos HTTP 540, 502, 503 e 504 como pausado_ou_rede', () => {
      for (const status of [540, 502, 503, 504]) {
        const porStatus = classificarErroSupabase({ status, message: 'Gateway failure' });
        expect(porStatus.tipo).toBe('pausado_ou_rede');

        const porTexto = classificarErroSupabase(new Error(`HTTP ${status} error from upstream`));
        expect(porTexto.tipo).toBe('pausado_ou_rede');
      }
    });

    it('classifica timeout e Project is paused como pausado_ou_rede', () => {
      const timeoutErr = classificarErroSupabase(new DOMException('The operation timed out', 'TimeoutError'));
      expect(timeoutErr.tipo).toBe('pausado_ou_rede');

      const pausedErr = classificarErroSupabase({ message: 'Project is paused' });
      expect(pausedErr.tipo).toBe('pausado_ou_rede');

      const timeoutMsg = classificarErroSupabase({ message: 'Request timeout after 15000ms' });
      expect(timeoutMsg.tipo).toBe('pausado_ou_rede');
    });

    it('classifica erros de permissão (401/403/RLS) como permissao', () => {
      expect(classificarErroSupabase({ status: 401, message: 'JWT expired' }).tipo).toBe('permissao');
      expect(classificarErroSupabase({ code: '42501', message: 'permission denied for table estadias' }).tipo).toBe(
        'permissao'
      );
      expect(classificarErroSupabase({ status: 403, message: 'Forbidden' }).tipo).toBe('permissao');
    });

    it('classifica erros 404 / PGRST116 como nao_encontrado', () => {
      expect(classificarErroSupabase({ status: 404, message: 'Not Found' }).tipo).toBe('nao_encontrado');
      expect(classificarErroSupabase({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }).tipo).toBe(
        'nao_encontrado'
      );
    });

    it('classifica erros genéricos como desconhecido com mensagem amigável', () => {
      const res = classificarErroSupabase(new Error('Falha de validação interna'));
      expect(res.tipo).toBe('desconhecido');
      expect(res.mensagemAmigavel.length).toBeGreaterThan(10);
    });
  });

  describe('verificarSaudeSupabase', () => {
    beforeEach(() => {
      vi.resetModules();
    });

    it('retorna modo local com ok=true quando não há credenciais configuradas', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', '');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');

      const { verificarSaudeSupabase } = await import('../services/db/client');
      const res = await verificarSaudeSupabase();

      expect(res).toEqual({ ok: true, modo: 'local' });
    });

    it('retorna modo local com ok=true quando as variáveis ainda são placeholder', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://exemplo-seu-projeto.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'exemplo-anon-key');

      const { verificarSaudeSupabase } = await import('../services/db/client');
      const res = await verificarSaudeSupabase();

      expect(res).toEqual({ ok: true, modo: 'local' });
    });

    it('retorna ok=true e latenciaMs quando Supabase está configurado e responde sem erro', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://projeto-real.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key-valida');

      const mod = await import('../services/db/client');
      const limitMock = vi.fn().mockResolvedValue({ data: [{ id: '1' }], error: null });
      const selectMock = vi.fn().mockReturnValue({ limit: limitMock });
      vi.spyOn(mod.supabase, 'from').mockReturnValue({ select: selectMock } as never);

      const res = await mod.verificarSaudeSupabase();

      expect(res.ok).toBe(true);
      expect(res.modo).toBe('supabase');
      expect(typeof res.latenciaMs).toBe('number');
      expect(mod.supabase.from).toHaveBeenCalledWith('estadias');
      expect(selectMock).toHaveBeenCalledWith('id');
      expect(limitMock).toHaveBeenCalledWith(1);
    });

    it('retorna ok=false e motivo amigável quando Supabase está pausado ou fora do ar', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://projeto-real.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key-valida');

      const mod = await import('../services/db/client');
      const limitMock = vi.fn().mockResolvedValue({
        data: null,
        error: { status: 540, message: 'Project is paused' }
      });
      const selectMock = vi.fn().mockReturnValue({ limit: limitMock });
      vi.spyOn(mod.supabase, 'from').mockReturnValue({ select: selectMock } as never);

      const res = await mod.verificarSaudeSupabase();

      expect(res.ok).toBe(false);
      expect(res.modo).toBe('supabase');
      expect(res.motivo).toContain('pausado ou acordando');
    });

    it('faz fallback para RPC obter_estadia quando SELECT direto recebe erro de permissão RLS', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://projeto-real.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key-valida');

      const mod = await import('../services/db/client');
      const limitMock = vi.fn().mockResolvedValue({
        data: null,
        error: { status: 401, code: '42501', message: 'permission denied for table estadias' }
      });
      const selectMock = vi.fn().mockReturnValue({ limit: limitMock });
      vi.spyOn(mod.supabase, 'from').mockReturnValue({ select: selectMock } as never);
      const rpcSpy = vi.spyOn(mod.supabase, 'rpc').mockResolvedValue({ data: null, error: null } as never);

      const res = await mod.verificarSaudeSupabase();

      expect(res.ok).toBe(true);
      expect(res.modo).toBe('supabase');
      expect(rpcSpy).toHaveBeenCalledWith('obter_estadia', { p_codigo: '__keepalive__' });
    });

    it('retorna ok=false quando a verificação atinge o timeout configurado', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://projeto-real.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key-valida');

      const mod = await import('../services/db/client');
      const neverResolves = new Promise(() => {});
      const selectMock = vi.fn().mockReturnValue({ limit: vi.fn().mockReturnValue(neverResolves) });
      vi.spyOn(mod.supabase, 'from').mockReturnValue({ select: selectMock } as never);

      const res = await mod.verificarSaudeSupabase(25);

      expect(res.ok).toBe(false);
      expect(res.modo).toBe('supabase');
      expect(res.motivo).toContain('pausado ou acordando');
    });
  });

  describe('comRetrySupabase e registrarLogAuditoria', () => {
    it('faz retry automático em erro de rede/pausado e resolve na segunda tentativa', async () => {
      let chamadas = 0;
      const resultado = await comRetrySupabase(
        async () => {
          chamadas += 1;
          if (chamadas === 1) {
            throw new TypeError('Failed to fetch');
          }
          return 'ok';
        },
        { tentativas: 2, atrasoMs: 1 }
      );

      expect(resultado).toBe('ok');
      expect(chamadas).toBe(2);
    });

    it('registrarLogAuditoria não derruba a operação principal quando o insert no Supabase falha', async () => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://projeto-real.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key-valida');

      const clientMod = await import('../services/db/client');
      const insertMock = vi.fn().mockResolvedValue({ error: { status: 503, message: 'Service Unavailable' } });
      vi.spyOn(clientMod.supabase, 'from').mockReturnValue({ insert: insertMock } as never);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { registrarLogAuditoria } = await import('../services/db/auditoriaService');

      const log = await registrarLogAuditoria({
        tipo_acao: 'TESTE_RESILIENCIA',
        titulo: 'Teste',
        descricao: 'Operação não pode falhar',
        usuario_nome: 'Teste',
        usuario_login: 'teste'
      });

      expect(log.tipo_acao).toBe('TESTE_RESILIENCIA');
      expect(insertMock).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalled();
    });
  });
});
