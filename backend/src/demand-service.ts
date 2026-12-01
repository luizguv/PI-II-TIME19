/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Consultas e conferências de demanda usadas por mais de uma tela:
 *            - demandSelect: SELECT padrão (listagem, dashboard e cadastro)
 *            - projectAccess / checkResponsible: vínculo de usuário com projeto
 *            - checkDeadline: prazo válido, não passado e fora de feriado nacional
 *            - demand: busca uma demanda depois do cadastro
 *            - audit: grava uma linha no histórico de alterações
 *            Quando algo está errado, as funções lançam um erro com o status HTTP
 *            (função fail de validation.ts) e o controller responde à tela.
 */

import { Connection } from "oracledb";
import { rows } from "./data/database";
import { fail } from "./validation";
import { User, ADMIN, validDate, today } from "./rules";
import { holidays } from "./holidays";

// SELECT padrão das demandas, com o nome do projeto e do responsável.
// Os aliases com aspas definem os nomes dos campos no JSON (Aula 10).
// EXCEÇÃO (SQL fora das aulas): CASE troca "Em Andamento" (banco) por "Em andamento" (tela)
// e TO_CHAR transforma as datas em texto. A listagem e o dashboard dos colegas dependem deste formato.
export const demandSelect = `
  SELECT d.id_demanda AS "id",
         d.titulo AS "titulo",
         d.descricao AS "descricao",
         d.tipo_demanda AS "tipo",
         d.prioridade AS "prioridade",
         CASE d.status
           WHEN 'Em Andamento' THEN 'Em andamento'
           WHEN 'Em Revisão' THEN 'Em revisão'
           ELSE d.status
         END AS "status",
         d.id_projeto AS "projetoId",
         p.nome AS "projetoNome",
         d.id_responsavel AS "responsavelId",
         u.nome AS "responsavelNome",
         TO_CHAR(d.data_criacao, 'YYYY-MM-DD"T"HH24:MI:SS') || 'Z' AS "dataCriacao",
         TO_CHAR(d.data_atualizacao, 'YYYY-MM-DD"T"HH24:MI:SS') || 'Z' AS "dataUltimaAtualizacao",
         TO_CHAR(d.prazo_finalizacao, 'YYYY-MM-DD') AS "prazoFinalizacao"
    FROM demandas d
    JOIN projetos p ON p.id_projeto = d.id_projeto
    LEFT JOIN usuarios u ON u.id_usuario = d.id_responsavel`;

// Confere se o projeto existe e se o usuário pode acessá-lo.
// Administrador acessa todos; os outros perfis só os projetos em que estão vinculados.
export async function projectAccess(conn: Connection, projectId: number, user: User) {
  const projetos = await rows(conn,
    `SELECT id_projeto AS "id" FROM projetos WHERE id_projeto = :id`,
    { id: projectId }
  );
  if (projetos.length === 0) {
    fail(404, "Projeto não encontrado.");
  }

  if (user.perfil === ADMIN) {
    return;
  }

  const vinculos = await rows(conn,
    `SELECT id_usuario AS "id" FROM projeto_usuarios
      WHERE id_projeto = :projeto AND id_usuario = :usuario`,
    { projeto: projectId, usuario: user.id }
  );
  if (vinculos.length === 0) {
    fail(403, "Você não participa deste projeto.");
  }
}

// Busca uma demanda pelo id (usado pelo cadastro para devolver a demanda recém-criada).
export async function demand(conn: Connection, demandId: number, user: User) {
  const demandas = await rows(conn, demandSelect + ` WHERE d.id_demanda = :id`, { id: demandId });
  if (demandas.length === 0) {
    fail(404, "Demanda não encontrada.");
  }
  const demanda = demandas[0];
  await projectAccess(conn, demanda.projetoId, user);
  return demanda;
}

// O responsável é opcional (null). Quando informado, precisa participar do projeto.
export async function checkResponsible(conn: Connection, responsible: number | null, project: number) {
  if (responsible === null) {
    return;
  }
  const vinculos = await rows(conn,
    `SELECT id_usuario AS "id" FROM projeto_usuarios
      WHERE id_projeto = :projeto AND id_usuario = :usuario`,
    { projeto: project, usuario: responsible }
  );
  if (vinculos.length === 0) {
    fail(400, "O responsável precisa pertencer ao projeto.");
  }
}

// O prazo é opcional (null). Quando informado: data real, não passada e fora de feriado nacional.
// Os feriados vêm da BrasilAPI (API externa exigida no escopo), consultada em holidays.ts.
export async function checkDeadline(value: unknown) {
  if (value === null) {
    return;
  }
  if (!validDate(value)) {
    fail(400, "Informe um prazo válido (AAAA-MM-DD).");
  }
  const prazo = String(value);

  if (prazo < today()) {
    fail(400, "O prazo não pode ser uma data passada.");
  }

  const ano = Number(prazo.substring(0, 4));
  const feriados = await holidays(ano);
  for (const feriado of feriados) {
    if (feriado.date === prazo) {
      fail(400, "O prazo não pode cair em feriado nacional: " + feriado.name + ".");
    }
  }
}

// Grava uma linha no histórico, com uma frase pronta para a tela.
// Exemplo: "João alterou o status de Aberta para Em andamento."
// Não usa autoCommit: quem chama confirma junto com a alteração da demanda,
// assim a demanda e o histórico são gravados juntos (ou nenhum dos dois).
export async function audit(conn: Connection, demandId: number, user: User,
                            field: string, before: unknown, after: unknown) {
  let anterior = null;
  if (before !== null && before !== undefined) {
    anterior = String(before);
  }
  let novo = null;
  if (after !== null && after !== undefined) {
    novo = String(after);
  }

  let descricao = "";
  if (field === "criação") {
    descricao = user.nome + " criou a demanda.";
  } else if (field === "status" && novo === "Cancelada") {
    descricao = user.nome + " cancelou a demanda.";
  } else if (field === "descrição") {
    // A descrição pode ter até 2000 caracteres: a frase não repete o texto inteiro
    descricao = user.nome + " alterou a descrição.";
  } else {
    descricao = user.nome + " alterou " + field + " de " + (anterior ?? "vazio") + " para " + (novo ?? "vazio") + ".";
  }

  await conn.execute(
    `INSERT INTO historico_alteracoes (id_demanda, id_usuario, campo, valor_anterior, valor_novo, descricao)
     VALUES (:demanda, :usuario, :campo, :anterior, :novo, :descricao)`,
    {
      demanda: demandId,
      usuario: user.id,
      campo: field,
      anterior: anterior,
      novo: novo,
      descricao: descricao
    }
  );
}
