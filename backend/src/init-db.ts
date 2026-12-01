/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Prepara o banco para testes (comando: npm run db:init).
 *            1. Executa o BD-PI2.sql (tabelas e triggers).
 *            2. Insere os dados de demonstração (contas, projetos e demandas),
 *               só se ainda não existirem. Nenhum dado existente é apagado.
 *            Na aula, o script SQL é executado à mão num cliente SQL; aqui o grupo
 *            automatizou para os avaliadores conseguirem montar o ambiente com um comando.
 */

import fs from "node:fs";
import path from "node:path";
import { Connection } from "oracledb";
import { initPool, getConn, closePool } from "./data/conexao";
import { hashPassword } from "./security";
import { ADMIN, LEADER, MEMBER } from "./rules";

// ---------------------------------------------------------------------------
// 1. Tabelas e triggers
// ---------------------------------------------------------------------------
// Lê o BD-PI2.sql e executa um comando de cada vez.
// Tabela que já existe é ignorada; trigger é recriado (CREATE OR REPLACE).
async function criarTabelas(conn: Connection) {
  // EXCEÇÃO (não está nas aulas): leitura de arquivo com fs.readFileSync.
  const arquivo = path.resolve(__dirname, "../database/BD-PI2.sql");
  const sql = fs.readFileSync(arquivo, "utf8");

  // No arquivo, cada comando termina com uma linha que tem só "/".
  const comandos = sql.split("\n/");

  for (const comando of comandos) {
    const texto = comando.trim();
    if (texto === "") {
      continue;
    }
    try {
      await conn.execute(texto);
    } catch (erro: any) {
      // ORA-00955: o objeto (tabela) já existe. Pode seguir, nada é apagado.
      if (erro.errorNum !== 955) {
        throw erro;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Dados de demonstração
// ---------------------------------------------------------------------------

// Procura o usuário pelo e-mail; se não existir, cadastra com a senha de demonstração.
async function buscarOuCriarUsuario(conn: Connection, nome: string, email: string, perfil: string) {
  const busca = await conn.execute<{ id: number }>(
    `SELECT id_usuario AS "id" FROM usuarios WHERE email = :email`,
    { email }
  );
  if (busca.rows?.[0]) {
    return busca.rows[0].id;
  }

  await conn.execute(
    `INSERT INTO usuarios (nome, email, perfil, senha) VALUES (:nome, :email, :perfil, :senha)`,
    { nome, email, perfil, senha: hashPassword("Pi2@2026Demo!") },
    { autoCommit: true }
  );

  const novo = await conn.execute<{ id: number }>(
    `SELECT id_usuario AS "id" FROM usuarios WHERE email = :email`,
    { email }
  );
  return novo.rows?.[0]?.id ?? 0;
}

// Procura o projeto pelo nome; se não existir, cadastra.
async function buscarOuCriarProjeto(conn: Connection, nome: string) {
  const busca = await conn.execute<{ id: number }>(
    `SELECT id_projeto AS "id" FROM projetos WHERE nome = :nome`,
    { nome }
  );
  if (busca.rows?.[0]) {
    return busca.rows[0].id;
  }

  await conn.execute(
    `INSERT INTO projetos (nome) VALUES (:nome)`,
    { nome },
    { autoCommit: true }
  );

  const novo = await conn.execute<{ id: number }>(
    `SELECT id_projeto AS "id" FROM projetos WHERE nome = :nome`,
    { nome }
  );
  return novo.rows?.[0]?.id ?? 0;
}

// Liga o usuário ao projeto, se ainda não estiver ligado.
async function vincular(conn: Connection, projeto: number, usuario: number) {
  const busca = await conn.execute(
    `SELECT id_usuario AS "id" FROM projeto_usuarios
      WHERE id_projeto = :projeto AND id_usuario = :usuario`,
    { projeto, usuario }
  );
  if (busca.rows?.[0]) {
    return;
  }

  await conn.execute(
    `INSERT INTO projeto_usuarios (id_projeto, id_usuario) VALUES (:projeto, :usuario)`,
    { projeto, usuario },
    { autoCommit: true }
  );
}

// Cria uma demanda de exemplo (com histórico e comentário), se ainda não existir.
async function criarDemandaExemplo(conn: Connection, titulo: string, tipo: string, prioridade: string,
                                   status: string, projeto: number, admin: number, lider: number, membro: number) {
  const busca = await conn.execute(
    `SELECT id_demanda AS "id" FROM demandas WHERE titulo = :titulo AND id_projeto = :projeto`,
    { titulo, projeto }
  );
  if (busca.rows?.[0]) {
    return;
  }

  await conn.execute(
    `INSERT INTO demandas (titulo, descricao, tipo_demanda, prioridade, status, id_projeto, id_responsavel, prazo_finalizacao)
     VALUES (:titulo, :descricao, :tipo, :prioridade, :status, :projeto, :responsavel, TRUNC(CURRENT_DATE) + 5)`,
    {
      titulo,
      descricao: "Demanda de carga inicial para demonstrar: " + titulo + ".",
      tipo,
      prioridade,
      status,
      projeto,
      responsavel: membro
    },
    { autoCommit: true }
  );

  const nova = await conn.execute<{ id: number }>(
    `SELECT id_demanda AS "id" FROM demandas WHERE titulo = :titulo AND id_projeto = :projeto`,
    { titulo, projeto }
  );
  const id = nova.rows?.[0]?.id ?? 0;

  await conn.execute(
    `INSERT INTO historico_alteracoes (id_demanda, id_usuario, campo, valor_novo, descricao)
     VALUES (:id, :usuario, 'carga inicial', :status, 'Carga inicial de demonstração.')`,
    { id, usuario: admin, status },
    { autoCommit: true }
  );

  await conn.execute(
    `INSERT INTO comentarios (id_demanda, id_usuario, texto)
     VALUES (:id, :usuario, 'Dados preparados para a demonstração.')`,
    { id, usuario: lider },
    { autoCommit: true }
  );
}

// Cria as contas, os projetos, os vínculos e as demandas de demonstração.
// Cada função auxiliar confere antes se o registro já existe, então pode rodar várias vezes.
async function inserirDadosIniciais(conn: Connection) {
  // Contas de demonstração (uma de cada perfil)
  const admin = await buscarOuCriarUsuario(conn, "Administrador demonstração", "admin@pi2.local", ADMIN);
  const lider = await buscarOuCriarUsuario(conn, "Líder demonstração", "lider@pi2.local", LEADER);
  const membro = await buscarOuCriarUsuario(conn, "Membro demonstração", "membro@pi2.local", MEMBER);

  // Dois projetos: o administrador participa dos dois; líder e membro, só do primeiro
  const projeto = await buscarOuCriarProjeto(conn, "PI2 — Demonstração");
  const restrito = await buscarOuCriarProjeto(conn, "PI2 — Projeto restrito");

  await vincular(conn, projeto, admin);
  await vincular(conn, restrito, admin);
  await vincular(conn, projeto, lider);
  await vincular(conn, projeto, membro);

  // Demandas em prioridades e etapas diferentes do fluxo
  await criarDemandaExemplo(conn, "Validar autenticação integrada", "Defeito", "Crítica", "Aberta", projeto, admin, lider, membro);
  await criarDemandaExemplo(conn, "Integrar indicadores do dashboard", "Tarefa", "Alta", "Em Andamento", projeto, admin, lider, membro);
  await criarDemandaExemplo(conn, "Revisar filtros da listagem", "Melhoria", "Média", "Em Revisão", projeto, admin, lider, membro);
  await criarDemandaExemplo(conn, "Documentar execução do projeto", "Documentação", "Baixa", "Concluída", projeto, admin, lider, membro);
  await criarDemandaExemplo(conn, "Preservar histórico de cancelamento", "Tarefa", "Alta", "Cancelada", projeto, admin, lider, membro);
  await criarDemandaExemplo(conn, "Revisar permissões de acesso", "Defeito", "Crítica", "Aberta", projeto, admin, lider, membro);
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------
// Função principal do script: abre o pool, cria as tabelas, insere os dados
// e sempre fecha a conexão e o pool no final (finally).
async function prepararBanco() {
  let conn;
  try {
    await initPool();
    conn = await getConn();
    await criarTabelas(conn);
    await inserirDadosIniciais(conn);
    console.log("Estrutura e carga inicial prontas. Nenhum dado existente foi apagado.");
  } catch (erro) {
    console.error("Falha na preparação do banco:", erro);
    process.exitCode = 1;
  } finally {
    if (conn) await conn.close();
    await closePool();
  }
}

prepararBanco();
