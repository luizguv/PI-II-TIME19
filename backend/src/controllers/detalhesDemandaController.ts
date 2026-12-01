/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Controllers da tela de Detalhes de Demanda.
 *            Cada função atende uma rota e segue o padrão da Aula 10:
 *            let conn → try { getConn, execute, responder } → catch (500) → finally (conn.close).
 *            O usuário logado vem de res.locals.usuario, preenchido pelo middleware de sessão do grupo.
 */

import { Request, Response } from "express";
import { Connection } from "oracledb";
import { getConn } from "../data/conexao";
import { demandSelect, checkDeadline, checkResponsible, audit } from "../demand-service";
import { transitions, User, ADMIN, MEMBER, statuses, types, priorities } from "../rules";

// Formato de cada demanda que volta do SELECT (os nomes vêm dos aliases do demandSelect)
interface DemandaBanco {
  id: number;
  titulo: string;
  descricao: string;
  tipo: string;
  prioridade: string;
  status: string;
  projetoId: number;
  projetoNome: string;
  responsavelId: number | null;
  responsavelNome: string | null;
  dataCriacao: string;
  dataUltimaAtualizacao: string;
  prazoFinalizacao: string | null;
}

// ---------------------------------------------------------------------------
// Funções auxiliares
// ---------------------------------------------------------------------------

// Busca uma demanda pelo id. Devolve o objeto ou null se não existir.
async function buscarDemanda(conn: Connection, id: number) {
  const result = await conn.execute<DemandaBanco>(
    demandSelect + ` WHERE d.id_demanda = :id`,
    { id }
  );
  return result.rows?.[0] ?? null;
}

// Administrador acessa todos os projetos; os outros perfis só os projetos em que estão vinculados.
async function temAcesso(conn: Connection, usuario: User, projetoId: number) {
  if (usuario.perfil === ADMIN) {
    return true;
  }
  const result = await conn.execute(
    `SELECT id_usuario AS "id" FROM projeto_usuarios
      WHERE id_projeto = :projeto AND id_usuario = :usuario`,
    { projeto: projetoId, usuario: usuario.id }
  );
  const linhas = result.rows ?? [];
  return linhas.length > 0;
}

// Busca o nome de um usuário (para o histórico mostrar nomes em vez de números)
async function buscarNomeUsuario(conn: Connection, id: number | null) {
  if (id === null) {
    return null;
  }
  const result = await conn.execute<{ nome: string }>(
    `SELECT nome AS "nome" FROM usuarios WHERE id_usuario = :id`,
    { id }
  );
  const usuario = result.rows?.[0];
  if (!usuario) {
    return null;
  }
  return usuario.nome;
}

// Acrescenta as permissões do usuário logado na demanda que vai para a tela
function montarResposta(demanda: DemandaBanco, usuario: User) {
  const encerrada = demanda.status === "Concluída" || demanda.status === "Cancelada";

  // Membro da Equipe não edita os dados; ninguém edita demanda encerrada
  const podeEditar = usuario.perfil !== MEMBER && !encerrada;

  // As transições permitidas vêm da regra central do grupo (rules.ts)
  const transicoesPermitidas = transitions(demanda.status, usuario, demanda.responsavelId);

  return {
    ...demanda,
    // A tela de cadastro lê estes dois campos direto; detalhes e edição leem dentro de "permissoes"
    podeEditar: podeEditar,
    transicoesPermitidas: transicoesPermitidas,
    permissoes: {
      podeEditar: podeEditar,
      transicoesPermitidas: transicoesPermitidas
    }
  };
}

// No banco o status fica "Em Andamento" / "Em Revisão"; na tela, "Em andamento" / "Em revisão"
function statusParaBanco(status: string) {
  if (status === "Em andamento") {
    return "Em Andamento";
  }
  if (status === "Em revisão") {
    return "Em Revisão";
  }
  return status;
}

// ---------------------------------------------------------------------------
// GET /api/demandas/:id
// Devolve a demanda com as permissões do usuário logado (podeEditar e transições).
// Responde 400 (id inválido), 404 (não existe) ou 403 (usuário sem vínculo com o projeto).
// ---------------------------------------------------------------------------
export async function getDemandaPorId(req: Request, res: Response) {
  const id = Number(req.params.id);
  const usuario: User = res.locals.usuario;

  if (!id || id <= 0) {
    return res.status(400).json({ mensagem: "Id da demanda inválido." });
  }

  let conn;
  try {
    conn = await getConn();

    const demanda = await buscarDemanda(conn, id);
    if (!demanda) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    if (!(await temAcesso(conn, usuario, demanda.projetoId))) {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    }

    return res.status(200).json(montarResposta(demanda, usuario));

  } catch (erro) {
    console.error(erro);
    return res.status(500).json({ mensagem: "Erro ao buscar a demanda!" });
  } finally {
    if (conn) await conn.close();
  }
}

// ---------------------------------------------------------------------------
// GET /api/demandas/:id/comentarios (mais recentes primeiro)
// Confere acesso à demanda e devolve { comentarios: [...] } com o nome de quem escreveu.
// ---------------------------------------------------------------------------
export async function listarComentarios(req: Request, res: Response) {
  const id = Number(req.params.id);
  const usuario: User = res.locals.usuario;

  if (!id || id <= 0) {
    return res.status(400).json({ mensagem: "Id da demanda inválido." });
  }

  let conn;
  try {
    conn = await getConn();

    const demanda = await buscarDemanda(conn, id);
    if (!demanda) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    if (!(await temAcesso(conn, usuario, demanda.projetoId))) {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    }

    // EXCEÇÃO (SQL fora das aulas): TO_CHAR transforma a data em texto; o 'Z' indica horário UTC
    const result = await conn.execute(
      `SELECT c.id_comentario AS "id",
              c.id_usuario AS "usuarioId",
              c.texto AS "texto",
              u.nome AS "usuarioNome",
              TO_CHAR(c.data_comentario, 'YYYY-MM-DD"T"HH24:MI:SS') || 'Z' AS "dataCriacao"
         FROM comentarios c
         JOIN usuarios u ON u.id_usuario = c.id_usuario
        WHERE c.id_demanda = :id
        ORDER BY c.data_comentario DESC`,
      { id }
    );

    return res.status(200).json({ comentarios: result.rows ?? [] });

  } catch (erro) {
    console.error(erro);
    return res.status(500).json({ mensagem: "Erro ao listar os comentários!" });
  } finally {
    if (conn) await conn.close();
  }
}

// ---------------------------------------------------------------------------
// POST /api/demandas/:id/comentarios
// Valida o texto (1 a 300 caracteres), confere acesso e grava com autoCommit.
// O autor é sempre o usuário logado (nunca um id enviado pela tela).
// ---------------------------------------------------------------------------
export async function criarComentario(req: Request, res: Response) {
  const id = Number(req.params.id);
  const usuario: User = res.locals.usuario;
  const { texto } = req.body ?? {};

  if (!id || id <= 0) {
    return res.status(400).json({ mensagem: "Id da demanda inválido." });
  }
  if (typeof texto !== "string" || !texto.trim() || texto.trim().length > 300) {
    return res.status(400).json({ mensagem: "O comentário deve ter entre 1 e 300 caracteres." });
  }

  let conn;
  try {
    conn = await getConn();

    const demanda = await buscarDemanda(conn, id);
    if (!demanda) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    if (!(await temAcesso(conn, usuario, demanda.projetoId))) {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    }

    await conn.execute(
      `INSERT INTO comentarios (id_demanda, id_usuario, texto)
       VALUES (:demanda, :usuario, :texto)`,
      { demanda: id, usuario: usuario.id, texto: texto.trim() },
      { autoCommit: true }
    );

    return res.status(201).json({ mensagem: "Comentário registrado." });

  } catch (erro) {
    console.error(erro);
    return res.status(500).json({ mensagem: "Erro ao registrar o comentário!" });
  } finally {
    if (conn) await conn.close();
  }
}

// ---------------------------------------------------------------------------
// GET /api/demandas/:id/historico (mais recentes primeiro)
// Confere acesso e devolve { historico: [...] } com a frase de cada alteração.
// ---------------------------------------------------------------------------
export async function listarHistorico(req: Request, res: Response) {
  const id = Number(req.params.id);
  const usuario: User = res.locals.usuario;

  if (!id || id <= 0) {
    return res.status(400).json({ mensagem: "Id da demanda inválido." });
  }

  let conn;
  try {
    conn = await getConn();

    const demanda = await buscarDemanda(conn, id);
    if (!demanda) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    if (!(await temAcesso(conn, usuario, demanda.projetoId))) {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    }

    // EXCEÇÃO (SQL fora das aulas): TO_CHAR transforma a data em texto; o 'Z' indica horário UTC
    const result = await conn.execute(
      `SELECT h.id_historico AS "id",
              h.campo AS "campo",
              h.valor_anterior AS "valorAnterior",
              h.valor_novo AS "valorNovo",
              h.descricao AS "descricao",
              u.nome AS "usuarioNome",
              TO_CHAR(h.data_alteracao, 'YYYY-MM-DD"T"HH24:MI:SS') || 'Z' AS "dataAlteracao"
         FROM historico_alteracoes h
         JOIN usuarios u ON u.id_usuario = h.id_usuario
        WHERE h.id_demanda = :id
        ORDER BY h.data_alteracao DESC`,
      { id }
    );

    return res.status(200).json({ historico: result.rows ?? [] });

  } catch (erro) {
    console.error(erro);
    return res.status(500).json({ mensagem: "Erro ao listar o histórico!" });
  } finally {
    if (conn) await conn.close();
  }
}

// ---------------------------------------------------------------------------
// GET /api/demandas/:id/responsaveis
// Quem pode ser responsável: só os usuários vinculados ao projeto da demanda.
// Membro da Equipe recebe 403, porque não pode trocar o responsável.
// ---------------------------------------------------------------------------
export async function listarResponsaveis(req: Request, res: Response) {
  const id = Number(req.params.id);
  const usuario: User = res.locals.usuario;

  if (usuario.perfil === MEMBER) {
    return res.status(403).json({ mensagem: "Você não pode alterar o responsável." });
  }
  if (!id || id <= 0) {
    return res.status(400).json({ mensagem: "Id da demanda inválido." });
  }

  let conn;
  try {
    conn = await getConn();

    const demanda = await buscarDemanda(conn, id);
    if (!demanda) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    if (!(await temAcesso(conn, usuario, demanda.projetoId))) {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    }

    const result = await conn.execute(
      `SELECT u.id_usuario AS "id", u.nome AS "nome", u.perfil AS "perfil"
         FROM usuarios u
         JOIN projeto_usuarios pu ON pu.id_usuario = u.id_usuario
        WHERE pu.id_projeto = :projeto
        ORDER BY u.nome`,
      { projeto: demanda.projetoId }
    );

    return res.status(200).json({ responsaveis: result.rows ?? [] });

  } catch (erro) {
    console.error(erro);
    return res.status(500).json({ mensagem: "Erro ao listar os responsáveis!" });
  } finally {
    if (conn) await conn.close();
  }
}

// ---------------------------------------------------------------------------
// PUT /api/demandas/:id → edita os dados (e o status, se vier)
// PATCH /api/demandas/:id/status → muda só o status
// As duas rotas usam salvarAlteracoes, que segue o PUT /alunos/:ra da Aula 10.
// ---------------------------------------------------------------------------
// PUT /api/demandas/:id: repassa tudo o que veio no corpo (título, descrição, tipo,
// prioridade, responsável, prazo e status) para salvarAlteracoes.
export async function atualizarDemanda(req: Request, res: Response) {
  return salvarAlteracoes(req, res, req.body ?? {});
}

// PATCH /api/demandas/:id/status: repassa só o status; os outros campos ficam como estão.
export async function atualizarStatus(req: Request, res: Response) {
  const { status } = req.body ?? {};
  return salvarAlteracoes(req, res, { status });
}

// Faz a alteração de verdade, em 9 passos: confere acesso, monta os novos valores,
// valida, confere permissões, consulta responsável e feriado, grava o histórico,
// faz o UPDATE (confirmando tudo junto) e devolve a demanda atualizada.
async function salvarAlteracoes(req: Request, res: Response, dados: any) {
  const id = Number(req.params.id);
  const usuario: User = res.locals.usuario;

  if (!id || id <= 0) {
    return res.status(400).json({ mensagem: "Id da demanda inválido." });
  }

  let conn;
  try {
    conn = await getConn();

    // 1. A demanda existe e o usuário tem acesso?
    const atual = await buscarDemanda(conn, id);
    if (!atual) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    if (!(await temAcesso(conn, usuario, atual.projetoId))) {
      return res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    }
    if (atual.status === "Concluída" || atual.status === "Cancelada") {
      return res.status(403).json({ mensagem: "Demanda encerrada não pode ser alterada." });
    }

    // 2. Começa com os valores atuais e troca só o que veio no corpo da requisição
    let titulo = atual.titulo;
    let descricao = atual.descricao;
    let tipo = atual.tipo;
    let prioridade = atual.prioridade;
    let status = atual.status;
    let responsavelId = atual.responsavelId;
    let prazo = atual.prazoFinalizacao;

    if (dados.titulo !== undefined) titulo = String(dados.titulo).trim();
    if (dados.descricao !== undefined) descricao = String(dados.descricao).trim();
    if (dados.tipo !== undefined) tipo = dados.tipo;
    if (dados.prioridade !== undefined) prioridade = dados.prioridade;
    if (dados.status !== undefined) status = dados.status;
    if (dados.prazoFinalizacao !== undefined) prazo = dados.prazoFinalizacao || null;
    if (dados.responsavelId !== undefined) {
      if (dados.responsavelId === null || dados.responsavelId === "") {
        responsavelId = null;
      } else {
        responsavelId = Number(dados.responsavelId);
      }
    }

    // 3. Validações dos valores
    if (dados.projetoId !== undefined && Number(dados.projetoId) !== atual.projetoId) {
      return res.status(400).json({ mensagem: "O projeto não pode ser alterado após a criação." });
    }
    if (titulo.length < 3 || titulo.length > 150) {
      return res.status(400).json({ mensagem: "O título deve ter entre 3 e 150 caracteres." });
    }
    if (descricao.length < 10 || descricao.length > 2000) {
      return res.status(400).json({ mensagem: "A descrição deve ter entre 10 e 2000 caracteres." });
    }
    if (!types.includes(tipo)) {
      return res.status(400).json({ mensagem: "Tipo inválido." });
    }
    if (!priorities.includes(prioridade)) {
      return res.status(400).json({ mensagem: "Prioridade inválida." });
    }
    if (!statuses.includes(status)) {
      return res.status(400).json({ mensagem: "Status inválido." });
    }
    if (responsavelId !== null && (!responsavelId || responsavelId <= 0)) {
      return res.status(400).json({ mensagem: "Responsável inválido." });
    }

    // 4. O que mudou?
    const mudouTitulo = titulo !== atual.titulo;
    const mudouDescricao = descricao !== atual.descricao;
    const mudouTipo = tipo !== atual.tipo;
    const mudouPrioridade = prioridade !== atual.prioridade;
    const mudouResponsavel = responsavelId !== atual.responsavelId;
    const mudouPrazo = prazo !== atual.prazoFinalizacao;
    const mudouStatus = status !== atual.status;
    const mudouDados = mudouTitulo || mudouDescricao || mudouTipo || mudouPrioridade || mudouResponsavel || mudouPrazo;

    if (!mudouDados && !mudouStatus) {
      return res.status(400).json({ mensagem: "Nenhuma alteração foi informada." });
    }

    // 5. Permissões (escopo: Membro da Equipe só muda o status das demandas atribuídas a ele)
    if (mudouDados && usuario.perfil === MEMBER) {
      return res.status(403).json({ mensagem: "Membros podem alterar apenas o status das demandas atribuídas a eles." });
    }
    if (mudouStatus && !transitions(atual.status, usuario, atual.responsavelId).includes(status)) {
      return res.status(403).json({ mensagem: "Transição de status não permitida para seu perfil." });
    }

    // 6. Regras que consultam o banco ou a API de feriados (lançam erro com status se falharem)
    if (mudouResponsavel) {
      await checkResponsible(conn, responsavelId, atual.projetoId);
    }
    if (mudouPrazo) {
      await checkDeadline(prazo);
    }

    // 7. Histórico: uma linha para cada campo alterado (ainda sem confirmar)
    if (mudouTitulo) await audit(conn, id, usuario, "título", atual.titulo, titulo);
    if (mudouDescricao) await audit(conn, id, usuario, "descrição", atual.descricao, descricao);
    if (mudouTipo) await audit(conn, id, usuario, "tipo", atual.tipo, tipo);
    if (mudouPrioridade) await audit(conn, id, usuario, "prioridade", atual.prioridade, prioridade);
    if (mudouResponsavel) {
      const nomeNovo = await buscarNomeUsuario(conn, responsavelId);
      await audit(conn, id, usuario, "responsável", atual.responsavelNome, nomeNovo);
    }
    if (mudouPrazo) await audit(conn, id, usuario, "prazo", atual.prazoFinalizacao, prazo);
    if (mudouStatus) await audit(conn, id, usuario, "status", atual.status, status);

    // 8. UPDATE com autoCommit: true. O commit confirma o UPDATE e também os INSERTs do
    //    histórico feitos acima nesta mesma conexão. Se algo falhar antes, nada é confirmado:
    //    a conexão é fechada no finally sem commit e o Oracle desfaz as alterações.
    await conn.execute(
      `UPDATE demandas
          SET titulo = :titulo,
              descricao = :descricao,
              tipo_demanda = :tipo,
              prioridade = :prioridade,
              id_responsavel = :responsavel,
              status = :status,
              prazo_finalizacao = TO_DATE(:prazo, 'YYYY-MM-DD'),
              data_atualizacao = CURRENT_TIMESTAMP
        WHERE id_demanda = :id`,
      {
        titulo,
        descricao,
        tipo,
        prioridade,
        responsavel: responsavelId,
        status: statusParaBanco(status),
        prazo,
        id
      },
      { autoCommit: true }
    );

    // 9. Busca a demanda atualizada para devolver à tela
    const atualizada = await buscarDemanda(conn, id);
    if (!atualizada) {
      return res.status(404).json({ mensagem: "Demanda não encontrada." });
    }
    const resposta = montarResposta(atualizada, usuario);

    let mensagem = "Demanda atualizada com sucesso.";
    if (dados.titulo === undefined && mudouStatus) {
      mensagem = "Status atualizado com sucesso.";
    }
    if (status === "Cancelada") {
      mensagem = "Demanda cancelada.";
    }

    return res.status(200).json({ ...resposta, mensagem, demanda: resposta });

  } catch (erro: any) {
    // Erros das conferências (responsável, prazo, feriado) já trazem o status HTTP e a mensagem
    if (erro.status) {
      return res.status(erro.status).json({ mensagem: erro.message });
    }
    console.error(erro);
    return res.status(500).json({ mensagem: "Erro ao atualizar a demanda!" });
  } finally {
    if (conn) await conn.close();
  }
}
