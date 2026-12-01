/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Controllers da tela de Detalhes de Demanda.
 *            Busca a demanda, os comentários, o histórico e os responsáveis no Oracle,
 *            registra comentários e repassa as edições para o demand-service.
 *            O usuário logado vem de res.locals.usuario (preenchido pelo middleware de sessão).
 */

import { Request, Response } from "express";
import { Connection } from "oracledb";
import { getConn } from "../data/conexao";
import { updateDemand } from "../demand-service";
import { transitions, User, MEMBER } from "../rules";

// Converte o id da URL em número. Devolve null se não for um inteiro positivo.
function lerId(texto: string): number | null {
  if (!/^\d+$/.test(texto)) {
    return null;
  }
  const id = Number(texto);
  if (id <= 0 || !Number.isSafeInteger(id)) {
    return null;
  }
  return id;
}

// No banco o status fica "Em Andamento" / "Em Revisão"; na tela mostramos "Em andamento" / "Em revisão".
function statusParaTela(statusBanco: string): string {
  if (statusBanco === "Em Andamento") {
    return "Em andamento";
  }
  if (statusBanco === "Em Revisão") {
    return "Em revisão";
  }
  return statusBanco;
}

// Busca uma demanda pelo id, já com o nome do projeto e do responsável.
// Devolve a linha do banco ou null se a demanda não existir.
async function buscarDemanda(conn: Connection, id: number) {
  const resultado = await conn.execute(
    `SELECT d.id_demanda, d.titulo, d.descricao, d.tipo_demanda, d.prioridade, d.status,
            d.id_projeto, p.nome AS projeto_nome, d.id_responsavel, u.nome AS responsavel_nome,
            TO_CHAR(d.data_criacao, 'YYYY-MM-DD"T"HH24:MI:SS') AS data_criacao,
            TO_CHAR(d.data_atualizacao, 'YYYY-MM-DD"T"HH24:MI:SS') AS data_atualizacao,
            TO_CHAR(d.prazo_finalizacao, 'YYYY-MM-DD') AS prazo_finalizacao
       FROM demandas d
       JOIN projetos p ON p.id_projeto = d.id_projeto
       LEFT JOIN usuarios u ON u.id_usuario = d.id_responsavel
      WHERE d.id_demanda = :id`,
    { id: id }
  );
  const linhas = (resultado.rows || []) as any[];
  if (linhas.length === 0) {
    return null;
  }
  return linhas[0];
}

// Administrador vê todos os projetos; os outros perfis só os projetos em que estão vinculados.
async function usuarioTemAcesso(conn: Connection, usuario: User, projetoId: number): Promise<boolean> {
  if (usuario.perfil === "Administrador") {
    return true;
  }
  const resultado = await conn.execute(
    `SELECT 1 FROM projeto_usuarios WHERE id_projeto = :projeto AND id_usuario = :usuario`,
    { projeto: projetoId, usuario: usuario.id }
  );
  const linhas = resultado.rows || [];
  return linhas.length > 0;
}

// Faz as checagens que toda rota de detalhes precisa: id válido, demanda existe e usuário tem acesso.
// Se algo falhar, já responde o erro para a tela e devolve null.
async function carregarDemandaOuResponderErro(conn: Connection, req: Request, res: Response) {
  const id = lerId(String(req.params.id));
  if (id === null) {
    res.status(400).json({ mensagem: "Id da demanda inválido." });
    return null;
  }

  const demanda = await buscarDemanda(conn, id);
  if (demanda === null) {
    res.status(404).json({ mensagem: "Demanda não encontrada." });
    return null;
  }

  const temAcesso = await usuarioTemAcesso(conn, res.locals.usuario, demanda.ID_PROJETO);
  if (!temAcesso) {
    res.status(403).json({ mensagem: "Você não tem acesso a esta demanda." });
    return null;
  }

  return demanda;
}

// Monta o JSON que a tela recebe, com os nomes de campo que o frontend usa.
function montarRespostaDemanda(linha: any, usuario: User) {
  const status = statusParaTela(linha.STATUS);
  const encerrada = status === "Concluída" || status === "Cancelada";

  // Membro da Equipe não edita os dados; ninguém edita demanda encerrada.
  const podeEditar = usuario.perfil !== MEMBER && !encerrada;

  // As transições permitidas vêm da regra central em rules.ts (a mesma usada ao salvar).
  const transicoesPermitidas = transitions(status, usuario, linha.ID_RESPONSAVEL);

  return {
    id: linha.ID_DEMANDA,
    titulo: linha.TITULO,
    descricao: linha.DESCRICAO,
    tipo: linha.TIPO_DEMANDA,
    prioridade: linha.PRIORIDADE,
    status: status,
    projetoId: linha.ID_PROJETO,
    projetoNome: linha.PROJETO_NOME,
    responsavelId: linha.ID_RESPONSAVEL,
    responsavelNome: linha.RESPONSAVEL_NOME,
    dataCriacao: linha.DATA_CRIACAO + "Z",
    dataUltimaAtualizacao: linha.DATA_ATUALIZACAO + "Z",
    prazoFinalizacao: linha.PRAZO_FINALIZACAO,
    // A tela de cadastro lê estes dois campos direto; as telas de detalhes e edição leem dentro de "permissoes".
    podeEditar: podeEditar,
    transicoesPermitidas: transicoesPermitidas,
    permissoes: {
      podeEditar: podeEditar,
      transicoesPermitidas: transicoesPermitidas
    }
  };
}

// GET /api/demandas/:id
export async function getDemandaPorId(req: Request, res: Response) {
  const conn = await getConn();
  try {
    const demanda = await carregarDemandaOuResponderErro(conn, req, res);
    if (demanda === null) {
      return;
    }
    res.json(montarRespostaDemanda(demanda, res.locals.usuario));
  } catch (erro) {
    res.status(500).json({ mensagem: "Não foi possível buscar a demanda." });
  } finally {
    await conn.close();
  }
}

// GET /api/demandas/:id/comentarios (mais recentes primeiro)
export async function listarComentarios(req: Request, res: Response) {
  const conn = await getConn();
  try {
    const demanda = await carregarDemandaOuResponderErro(conn, req, res);
    if (demanda === null) {
      return;
    }

    const resultado = await conn.execute(
      `SELECT c.id_comentario, c.id_usuario, c.texto, u.nome AS usuario_nome,
              TO_CHAR(c.data_comentario, 'YYYY-MM-DD"T"HH24:MI:SS') AS data_comentario
         FROM comentarios c
         JOIN usuarios u ON u.id_usuario = c.id_usuario
        WHERE c.id_demanda = :id
        ORDER BY c.data_comentario DESC`,
      { id: demanda.ID_DEMANDA }
    );

    const linhas = (resultado.rows || []) as any[];
    const comentarios = [];
    for (const linha of linhas) {
      comentarios.push({
        id: linha.ID_COMENTARIO,
        usuarioId: linha.ID_USUARIO,
        texto: linha.TEXTO,
        usuarioNome: linha.USUARIO_NOME,
        dataCriacao: linha.DATA_COMENTARIO + "Z"
      });
    }
    res.json({ comentarios: comentarios });
  } catch (erro) {
    res.status(500).json({ mensagem: "Não foi possível listar os comentários." });
  } finally {
    await conn.close();
  }
}

// POST /api/demandas/:id/comentarios
// O autor do comentário é sempre o usuário logado (nunca um id enviado pela tela).
export async function criarComentario(req: Request, res: Response) {
  let texto = "";
  if (req.body && typeof req.body.texto === "string") {
    texto = req.body.texto.trim();
  }
  if (texto.length === 0 || texto.length > 300) {
    res.status(400).json({ mensagem: "O comentário deve ter entre 1 e 300 caracteres." });
    return;
  }

  const conn = await getConn();
  try {
    const demanda = await carregarDemandaOuResponderErro(conn, req, res);
    if (demanda === null) {
      return;
    }

    await conn.execute(
      `INSERT INTO comentarios (id_demanda, id_usuario, texto) VALUES (:demanda, :usuario, :texto)`,
      { demanda: demanda.ID_DEMANDA, usuario: res.locals.usuario.id, texto: texto }
    );
    await conn.commit();
    res.status(201).json({ mensagem: "Comentário registrado." });
  } catch (erro) {
    await conn.rollback();
    res.status(500).json({ mensagem: "Não foi possível registrar o comentário." });
  } finally {
    await conn.close();
  }
}

// GET /api/demandas/:id/historico (mais recentes primeiro)
export async function listarHistorico(req: Request, res: Response) {
  const conn = await getConn();
  try {
    const demanda = await carregarDemandaOuResponderErro(conn, req, res);
    if (demanda === null) {
      return;
    }

    const resultado = await conn.execute(
      `SELECT h.id_historico, h.campo, h.valor_anterior, h.valor_novo, h.descricao,
              u.nome AS usuario_nome,
              TO_CHAR(h.data_alteracao, 'YYYY-MM-DD"T"HH24:MI:SS') AS data_alteracao
         FROM historico_alteracoes h
         JOIN usuarios u ON u.id_usuario = h.id_usuario
        WHERE h.id_demanda = :id
        ORDER BY h.data_alteracao DESC`,
      { id: demanda.ID_DEMANDA }
    );

    const linhas = (resultado.rows || []) as any[];
    const historico = [];
    for (const linha of linhas) {
      // Registros antigos podem não ter descrição pronta; nesse caso montamos "campo: antes → depois".
      let descricao = linha.DESCRICAO;
      if (!descricao) {
        const antes = linha.VALOR_ANTERIOR || "—";
        const depois = linha.VALOR_NOVO || "—";
        descricao = linha.CAMPO + ": " + antes + " → " + depois;
      }
      historico.push({
        id: linha.ID_HISTORICO,
        campo: linha.CAMPO,
        valorAnterior: linha.VALOR_ANTERIOR,
        valorNovo: linha.VALOR_NOVO,
        descricao: descricao,
        usuarioNome: linha.USUARIO_NOME,
        dataAlteracao: linha.DATA_ALTERACAO + "Z"
      });
    }
    res.json({ historico: historico });
  } catch (erro) {
    res.status(500).json({ mensagem: "Não foi possível listar o histórico." });
  } finally {
    await conn.close();
  }
}

// GET /api/demandas/:id/responsaveis
// Lista quem pode ser responsável: só os usuários vinculados ao projeto da demanda.
export async function listarResponsaveis(req: Request, res: Response) {
  if (res.locals.usuario.perfil === MEMBER) {
    res.status(403).json({ mensagem: "Você não pode alterar o responsável." });
    return;
  }

  const conn = await getConn();
  try {
    const demanda = await carregarDemandaOuResponderErro(conn, req, res);
    if (demanda === null) {
      return;
    }

    const resultado = await conn.execute(
      `SELECT u.id_usuario, u.nome, u.perfil
         FROM usuarios u
         JOIN projeto_usuarios pu ON pu.id_usuario = u.id_usuario
        WHERE pu.id_projeto = :projeto
        ORDER BY u.nome`,
      { projeto: demanda.ID_PROJETO }
    );

    const linhas = (resultado.rows || []) as any[];
    const responsaveis = [];
    for (const linha of linhas) {
      responsaveis.push({ id: linha.ID_USUARIO, nome: linha.NOME, perfil: linha.PERFIL });
    }
    res.json({ responsaveis: responsaveis });
  } catch (erro) {
    res.status(500).json({ mensagem: "Não foi possível listar os responsáveis." });
  } finally {
    await conn.close();
  }
}

// PUT /api/demandas/:id
// As validações (permissão, transição de status, feriado) e o histórico ficam no demand-service,
// que também é usado pelo cadastro. Aqui só repassamos e devolvemos o resultado.
export async function atualizarDemanda(req: Request, res: Response) {
  try {
    const demanda = await updateDemand(res.locals.usuario, req.params.id, req.body);
    res.json({ ...demanda, mensagem: "Demanda atualizada com sucesso.", demanda: demanda });
  } catch (erro: any) {
    responderErroDoServico(res, erro);
  }
}

// PATCH /api/demandas/:id/status
// Igual à edição, mas envia só o novo status.
export async function atualizarStatus(req: Request, res: Response) {
  let novoStatus = undefined;
  if (req.body) {
    novoStatus = req.body.status;
  }

  try {
    const demanda = await updateDemand(res.locals.usuario, req.params.id, { status: novoStatus });
    let mensagem = "Status atualizado com sucesso.";
    if (demanda.status === "Cancelada") {
      mensagem = "Demanda cancelada.";
    }
    res.json({ ...demanda, mensagem: mensagem, demanda: demanda });
  } catch (erro: any) {
    responderErroDoServico(res, erro);
  }
}

// O demand-service lança erros com "status" (400, 403, 404, 503) e uma mensagem para a tela.
// Erro sem status é falha inesperada (ex.: banco fora do ar): respondemos 500 com mensagem genérica.
function responderErroDoServico(res: Response, erro: any) {
  if (erro && erro.status) {
    res.status(erro.status).json({ mensagem: erro.message });
  } else {
    console.error("Falha ao atualizar demanda:", erro && (erro.code || erro.message));
    res.status(500).json({ mensagem: "Não foi possível atualizar a demanda." });
  }
}