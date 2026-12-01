/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Conexão com o Oracle (mesmo modelo do db.ts da Aula 10).
 *            initPool() cria o pool, getConn() entrega uma conexão para a rota
 *            e closePool() fecha o pool quando o servidor é encerrado.
 */

import oracledb from "oracledb";
import "dotenv/config";

// Credenciais lidas do arquivo .env (assim a senha não fica escrita no código)
const {
  ORACLE_HOST,
  ORACLE_PORT,
  ORACLE_SERVICE,
  ORACLE_USER,
  ORACLE_PASSWORD
} = process.env;

// Endereço do banco no formato HOST:PORTA/SERVIÇO
const connectString = `${ORACLE_HOST}:${ORACLE_PORT}/${ORACLE_SERVICE}`;

// Os SELECTs devolvem cada linha como objeto: { NOME: "João", ... }
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

// Cria o pool de conexões. O servidor só começa a atender depois disso.
export async function initPool() {
  await oracledb.createPool({
    user: ORACLE_USER,
    password: ORACLE_PASSWORD,
    connectString,
    poolMin: 1,       // mínimo de conexões mantidas abertas
    poolMax: 10,      // máximo de conexões ao mesmo tempo
    poolIncrement: 1  // cria uma conexão por vez quando precisar de mais
  });
}

// Pega uma conexão do pool. A rota devolve com conn.close() no finally.
export async function getConn() {
  const conn = await oracledb.getPool().getConnection();

  await conn.execute("ALTER SESSION SET TIME_ZONE = '+00:00'");

  return conn;
}

// Fecha o pool ao encerrar o servidor. O 10 é o tempo (em segundos) para terminar o que está em uso.
export async function closePool() {
  try {
    await oracledb.getPool().close(10);
  } catch {
    /* o pool pode não existir, ignore */
  }
}
