/*
 * Autor: Leonardo Gambaroni Alves
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Controller da listagem de demandas (GET /api/demandas) no Oracle,
 *            com controle de acesso por projeto, filtros, busca textual e ordenação.
 */

import type { Request, Response } from 'express';
import type { SessionLocals } from '../middleware/session';
import { connection, rows } from '../data/database';
import { demandSelect } from '../demand-service';
import { ADMIN, statuses, priorities, types } from '../rules';
import { choice, fail, id, text } from '../validation';

/**
 * Consulta as demandas no banco Oracle aplicando as permissões do usuário,
 * filtros opcionais, busca textual em título/descrição e ordenação segura.
 */
export async function listDemands(req: Request, res: Response<unknown, SessionLocals>) {
  // Obtém o usuário autenticado preenchido anteriormente pelo middleware de sessão.
  const { usuario } = res.locals;

  return connection(async c => {
    const where: string[] = [];
    const binds: any = {};

    // Perfis diferentes de Administrador só enxergam demandas dos projetos em que participam.
    if (usuario.perfil !== ADMIN) {
      where.push(
        'EXISTS (SELECT 1 FROM projeto_usuarios pu WHERE pu.id_projeto = d.id_projeto AND pu.id_usuario = :usuario)'
      );
      binds.usuario = usuario.id;
    }

    // Valida filtros de opções fixas (status, prioridade e tipo) usando choice e binds SQL.
    for (const [key, column, values] of [
      ['status', 'd.status', statuses],
      ['prioridade', 'd.prioridade', priorities],
      ['tipo', 'd.tipo_demanda', types],
    ] as const) {
      const value = req.query[key];
      if (value) {
        const normalized = choice(value, [...values], key);
        where.push(`LOWER(${column}) = LOWER(:${key})`);
        binds[key] = normalized;
      }
    }

    // Valida filtros numéricos (projetoId e responsavelId) garantindo inteiros positivos.
    for (const [key, column] of [
      ['projetoId', 'd.id_projeto'],
      ['responsavelId', 'd.id_responsavel'],
    ]) {
      if (req.query[key]) {
        where.push(`${column} = :${key}`);
        binds[key] = id(req.query[key]);
      }
    }

    // Aplica busca textual por título ou descrição escapando curingas de LIKE (\, % e _).
    if (req.query.busca) {
      const search = text(req.query.busca, 'Busca', 1, 150)
        .toLowerCase()
        .replace(/[\\%_]/g, '\\$&');
      where.push(
        "(LOWER(d.titulo) LIKE :busca ESCAPE '\\' OR LOWER(d.descricao) LIKE :busca ESCAPE '\\')"
      );
      binds.busca = `%${search}%`;
    }

    // A chave recebida seleciona uma expressão SQL de uma lista fechada (evita injeção no ORDER BY).
    const orders: Record<string, string> = {
      dataCriacao: 'd.data_criacao DESC',
      titulo: 'LOWER(d.titulo)',
      prazoFinalizacao: 'd.prazo_finalizacao NULLS LAST',
      prioridade:
        "CASE d.prioridade WHEN 'Crítica' THEN 1 WHEN 'Alta' THEN 2 WHEN 'Média' THEN 3 ELSE 4 END",
      status:
        "CASE LOWER(d.status) WHEN 'aberta' THEN 1 WHEN 'em andamento' THEN 2 WHEN 'em revisão' THEN 3 WHEN 'concluída' THEN 4 ELSE 5 END",
    };

    const order = req.query.ordenarPor || 'dataCriacao';
    if (typeof order !== 'string' || !Object.prototype.hasOwnProperty.call(orders, order)) {
      fail(400, 'Ordenação inválida.');
    }

    // Executa a consulta parametrizada no Oracle e devolve total e lista em JSON.
    const result = await rows(
      c,
      demandSelect +
        (where.length ? ' WHERE ' + where.join(' AND ') : '') +
        ` ORDER BY ${orders[order as string]}, d.id_demanda`,
      binds
    );

    return res.json({ sucesso: true, total: result.length, demandas: result });
  });
}
