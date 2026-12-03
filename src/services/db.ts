export type {
  Estadia,
  AdiantamentoEstadia,
  EstadiaPublica,
  StatusPedido,
  PagamentoNota,
  AnexoPedido,
  ItemPedidoBanco,
  HistoricoEdicaoPedido,
  PedidoBanco,
  LogAuditoria,
  UsuarioEquipe,
  AuthUserMetadata,
  AuthUser,
  AuthSession,
  SessaoAtiva,
  UsuarioAtivo,
  AuthChangeCallback,
  AuthSubscription,
  LixeiraItem,
  ItemDiferencaDetalhada,
  ResultadoDiferencasItens,
  DadosRegistrarLogAuditoria,
  DadosCriarEstadia,
  DadosAdicionarAdiantamento,
  DadosCriarPedido,
  ResultadoCriarPedido,
  DadosRegistrarPagamentoNota
} from './db/types';

export type {
  TipoErroSupabase,
  ErroSupabaseClassificado,
  StatusSaudeSupabase
} from './db/client';

export {
  isSupabaseConfigured,
  supabase,
  sanitizarTermoPostgrest,
  classificarErroSupabase,
  verificarSaudeSupabase,
  comRetrySupabase
} from './db/client';

export {
  purificarArmazenamentoLocal,
  parseMoedaBRL
} from './db/localStore';

export {
  USUARIOS_EQUIPE,
  loginEquipe,
  logoutEquipe,
  getSessaoAtual,
  getUsuarioAtual,
  onMudancaAuth
} from './db/authService';

export {
  registrarLogAuditoria,
  listarLogsAuditoria
} from './db/auditoriaService';

export {
  listarEstadias,
  criarEstadia,
  atualizarEstadia,
  alterarStatusEstadia,
  excluirEstadia,
  recuperarEstadia,
  adicionarAdiantamentoEstadia,
  removerAdiantamentoEstadia
} from './db/estadiasService';

export {
  obterEstadiaPorCodigo,
  criarPedido,
  listarPedidosPorEstadia,
  listarTodosPedidos,
  alterarStatusPedido,
  calcularDiferencasItensPedido,
  editarItensPedido
} from './db/pedidosService';

export {
  adicionarAnexosPedido,
  atualizarAnexoPedido,
  removerAnexoPedido,
  registrarPagamentoNotaPedido
} from './db/anexosPagamentosService';
