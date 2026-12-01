/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Funções de apoio usadas pelos controllers do grupo
 *            (login, cadastro, listagem, dashboard e sessão).
 *            Todas seguem o padrão da Aula 10: pegar conexão, executar o SQL
 *            e devolver a conexão ao pool no finally.
 */

import oracledb, { Connection } from "oracledb";
import { getConn } from "./conexao";

// Abre uma conexão, executa o "trabalho" recebido e fecha a conexão no finally,
// mesmo se der erro. Se o trabalho não fizer commit, o Oracle desfaz as alterações ao fechar.
// EXCEÇÃO (não está nas aulas): recebe uma função como parâmetro. Os controllers dos
// colegas foram escritos assim: connection(async c => { ... }).
export async function connection(trabalho: (conn: Connection) => Promise<any>) {
  let conn;
  try {
    conn = await getConn();
    return await trabalho(conn);
  } finally {
    if (conn) await conn.close();
  }
}

// Executa um SELECT e devolve as linhas (ou [] se não vier nada).
// O <T> é o mesmo recurso de conn.execute<UsuarioBanco>(...) da Aula 11:
// diz ao TypeScript o formato de cada linha.
export async function rows<T = any>(conn: Connection, sql: string, binds: any = {}): Promise<T[]> {
  const resultado = await conn.execute<T>(sql, binds);
  return resultado.rows ?? [];
}

// Executa um INSERT ... RETURNING ... INTO :newId e devolve o id gerado pelo banco.
// EXCEÇÃO (não está nas aulas): parâmetro de saída (BIND_OUT). Usado pelo cadastro de demandas.
export async function insertId(conn: Connection, sql: string, binds: any): Promise<number> {
  const resultado = await conn.execute(sql, {
    ...binds,
    newId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
  });
  const saida = resultado.outBinds as { newId: number[] };
  return saida.newId[0];
}
