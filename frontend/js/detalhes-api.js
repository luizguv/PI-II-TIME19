/*
  Autor: João Pedro Silveira de Souza
  Componente: Projeto Integrador II - PUC-Campinas
  Arquivo: detalhes-api.js
  Responsabilidade: concentrar as chamadas da tela de Detalhes de Demanda para a API
  (mesmo modelo do api.js das Aulas 08 e 11).

  Rotas usadas:
  GET    /api/demandas/:id
  GET    /api/demandas/:id/comentarios
  POST   /api/demandas/:id/comentarios
  GET    /api/demandas/:id/historico
  PATCH  /api/demandas/:id/status
*/

// O site e a API usam a mesma origem (http://localhost:3000), então basta o caminho.
const API_BASE_URL = "/api";

// Função comum para todas as chamadas: envia o cookie da sessão e trata a resposta.
async function requisicaoApi(caminho, opcoes = {}) {
  const resposta = await fetch(`${API_BASE_URL}${caminho}`, {
    ...opcoes,
    credentials: "same-origin" // O navegador envia o cookie da sessão.
  });
  return await tratarRespostaApi(resposta);
}

// Se a API respondeu com erro (400, 401, 403, 404, 500...), vira um Error com a mensagem dela.
async function tratarRespostaApi(resposta) {
  const dados = await resposta.json();

  if (!resposta.ok) {
    const mensagem = dados.mensagem || "Erro na requisição";
    throw new Error(mensagem);
  }
  return dados;
}

// GET /api/demandas/:id → devolve a demanda com as permissões do usuário logado
async function buscarDemandaApi(id) {
  return await requisicaoApi(`/demandas/${id}`);
}

// GET /api/demandas/:id/comentarios → devolve { comentarios: [...] }, mais recentes primeiro
async function listarComentariosApi(id) {
  return await requisicaoApi(`/demandas/${id}/comentarios`);
}

// POST /api/demandas/:id/comentarios → grava o comentário; o autor é o usuário logado
async function cadastrarComentarioApi(id, texto) {
  return await requisicaoApi(`/demandas/${id}/comentarios`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ texto })
  });
}

// GET /api/demandas/:id/historico → devolve { historico: [...] }, mais recentes primeiro
async function listarHistoricoApi(id) {
  return await requisicaoApi(`/demandas/${id}/historico`);
}

// PATCH /api/demandas/:id/status → muda só o status; devolve { mensagem, demanda }
async function alterarStatusApi(id, status) {
  return await requisicaoApi(`/demandas/${id}/status`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ status })
  });
}

// Dados recebidos do banco entram como texto, mesmo ao montar HTML (igual ao api.js da Aula 11).
function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[caractere]));
}
