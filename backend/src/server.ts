/*
 * Autor: João Pedro Silveira de Souza
 * Componente: Projeto Integrador II - PUC-Campinas
 * Descrição: Inicialização do servidor (mesmo modelo do index.ts da Aula 10).
 *            Primeiro cria o pool do Oracle; só depois abre a porta HTTP.
 *            Ctrl+C (SIGINT) ou o encerramento pelo sistema (SIGTERM) fecham o pool.
 *            As rotas e o middleware ficam em app.ts e api.ts.
 */

import "dotenv/config";
import { initPool, closePool } from "./data/conexao";
import { app } from "./app";

const PORT = Number(process.env.PORT ?? 3000);

async function iniciarServidor() {
  try {
    // Prepara o pool de conexões com o Oracle.
    await initPool();

    // Inicia o servidor HTTP.
    app.listen(PORT, () => {
      console.log(`Servidor ativo em http://localhost:${PORT}`);
    });

    // Registra o encerramento ao pressionar Ctrl+C.
    process.on("SIGINT", encerrarServidor);

    // Registra o encerramento solicitado pelo ambiente.
    process.on("SIGTERM", encerrarServidor);
  } catch (erro) {
    console.error("Falha ao iniciar o servidor. Verifique VPN, backend/.env e banco:", erro);
    process.exit(1);
  }
}

async function encerrarServidor() {
  try {
    await closePool();
    console.log("Pool de conexões encerrado.");
    process.exit(0);
  } catch (erro) {
    console.error("Falha ao encerrar o pool:", erro);
    process.exit(1);
  }
}

iniciarServidor();
