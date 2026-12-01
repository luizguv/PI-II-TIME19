/*
  Autor: João Pedro Silveira de Souza
  Componente: Projeto Integrador II - PUC-Campinas
  Arquivo: detalhes-demanda.js
  Responsabilidade: controlar a página detalhes-demanda.html.

  Funções principais:
  - carregar a demanda, os comentários e o histórico
  - mostrar os dados na tela
  - enviar comentário
  - alterar o status (incluindo cancelar)

  As chamadas à API ficam em detalhes-api.js.
*/

// Id da demanda que veio na URL (ex: detalhes-demanda.html?id=5)
let idDemanda = null;

async function iniciarTela() {
  const parametros = new URLSearchParams(window.location.search);
  idDemanda = parametros.get("id");

  document.getElementById("formComentarios").addEventListener("submit", enviarComentario);
  document.getElementById("comentario").addEventListener("input", atualizarContador);
  document.getElementById("botaoAtualizarStatus").addEventListener("click", alterarStatus);

  if (!idDemanda || !Number(idDemanda)) {
    exibirErro("erroGeral", "Selecione uma demanda na listagem.");
    return;
  }

  try {
    const demanda = await buscarDemandaApi(idDemanda);
    mostrarDemanda(demanda);
    document.getElementById("conteudoDemanda").hidden = false;
  } catch (erro) {
    // Ex.: "Demanda não encontrada." ou "Você não tem acesso a esta demanda."
    exibirErro("erroGeral", erro.message);
    return;
  }

  await carregarComentarios();
  await carregarHistorico();
}

// ---------------------------------------------------------------------------
// Mostrar os dados
// ---------------------------------------------------------------------------

function mostrarDemanda(demanda) {
  document.getElementById("tituloDemanda").textContent = `Demanda #${demanda.id} - ${demanda.titulo}`;
  document.getElementById("valorClassificacao").textContent = demanda.tipo;
  document.getElementById("valorPrioridade").textContent = demanda.prioridade;
  document.getElementById("valorStatus").textContent = demanda.status;
  document.getElementById("valorDescricao").textContent = demanda.descricao;
  document.getElementById("valorProjeto").textContent = demanda.projetoNome;
  document.getElementById("valorResponsavel").textContent = demanda.responsavelNome || "Sem responsável";
  document.getElementById("valorCriadoEm").textContent = formatarDataHora(demanda.dataCriacao);
  document.getElementById("valorPrazo").textContent = formatarData(demanda.prazoFinalizacao);
  document.getElementById("valorAtualizacao").textContent = formatarDataHora(demanda.dataUltimaAtualizacao);

  // O botão Editar só aparece para quem pode editar (a API informa em permissoes)
  const botaoEditar = document.getElementById("editarDemanda");
  botaoEditar.href = `edicao-demanda.html?id=${demanda.id}`;
  botaoEditar.hidden = !demanda.permissoes.podeEditar;

  // O select de status recebe só as opções que este usuário pode escolher
  const select = document.getElementById("novoStatus");
  const opcoes = demanda.permissoes.transicoesPermitidas;
  select.innerHTML = "";

  opcoes.forEach((status) => {
    let texto = status;
    if (status === "Cancelada") {
      texto = "Cancelar demanda";
    }
    select.innerHTML += `<option value="${escaparHtml(status)}">${escaparHtml(texto)}</option>`;
  });

  document.getElementById("secaoStatus").hidden = opcoes.length === 0;
  esconderErro("erroStatus");
}

async function carregarComentarios() {
  const lista = document.getElementById("listaComentarios");

  try {
    const dados = await listarComentariosApi(idDemanda);
    lista.innerHTML = "";

    if (dados.comentarios.length === 0) {
      lista.innerHTML = "<p>Nenhum comentário ainda.</p>";
      return;
    }

    dados.comentarios.forEach((comentario) => {
      lista.innerHTML += `
        <div class="comentario-item">
          <p class="comentario-autor">
            ${escaparHtml(comentario.usuarioNome)}
            <span class="comentario-data">${escaparHtml(formatarDataHora(comentario.dataCriacao))}</span>
          </p>
          <p class="comentario-texto">${escaparHtml(comentario.texto)}</p>
        </div>
      `;
    });
  } catch (erro) {
    lista.innerHTML = `<p>Não foi possível carregar os comentários: ${escaparHtml(erro.message)}</p>`;
  }
}

async function carregarHistorico() {
  const lista = document.getElementById("listaHistorico");

  try {
    const dados = await listarHistoricoApi(idDemanda);
    lista.innerHTML = "";

    dados.historico.forEach((item) => {
      lista.innerHTML += `
        <p>${escaparHtml(formatarDataHora(item.dataAlteracao))} - ${escaparHtml(item.descricao || item.campo)}</p>
      `;
    });
  } catch (erro) {
    lista.innerHTML = `<p>Não foi possível carregar o histórico: ${escaparHtml(erro.message)}</p>`;
  }
}

// ---------------------------------------------------------------------------
// Ações do usuário
// ---------------------------------------------------------------------------

function atualizarContador() {
  const tamanho = document.getElementById("comentario").value.length;
  document.getElementById("contador").textContent = `${tamanho}/300`;
}

async function enviarComentario(evento) {
  evento.preventDefault();
  esconderErro("erroComentario");

  const campo = document.getElementById("comentario");
  const botao = document.getElementById("botaoComentario");
  const texto = campo.value.trim();

  if (!texto) {
    exibirErro("erroComentario", "ERRO! Digite um comentário antes de enviar.");
    return;
  }
  if (texto.length > 300) {
    exibirErro("erroComentario", "ERRO! O comentário não pode ter mais que 300 caracteres.");
    return;
  }

  botao.disabled = true;
  try {
    await cadastrarComentarioApi(idDemanda, texto);
    campo.value = "";
    atualizarContador();
    await carregarComentarios();
  } catch (erro) {
    exibirErro("erroComentario", `ERRO! ${erro.message}`);
  } finally {
    botao.disabled = false;
  }
}

async function alterarStatus() {
  esconderErro("erroStatus");

  const novoStatus = document.getElementById("novoStatus").value;
  const botao = document.getElementById("botaoAtualizarStatus");

  if (!novoStatus) {
    exibirErro("erroStatus", "ERRO! Escolha o novo status.");
    return;
  }

  // EXCEÇÃO (não está nas aulas): confirm() pede confirmação antes de cancelar.
  // Na aula, a confirmação é feita com modal do Bootstrap, que este projeto não usa.
  if (novoStatus === "Cancelada" && !confirm("Deseja realmente cancelar esta demanda?")) {
    return;
  }

  botao.disabled = true;
  try {
    const dados = await alterarStatusApi(idDemanda, novoStatus);
    mostrarDemanda(dados.demanda);

    const sucesso = document.getElementById("mensagemSucesso");
    sucesso.textContent = dados.mensagem;
    sucesso.hidden = false;

    await carregarHistorico();
  } catch (erro) {
    exibirErro("erroStatus", `ERRO! ${erro.message}`);
  } finally {
    botao.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Mensagens e datas
// ---------------------------------------------------------------------------

function exibirErro(idElemento, mensagem) {
  const elemento = document.getElementById(idElemento);
  elemento.textContent = mensagem;
  elemento.hidden = false;
}

function esconderErro(idElemento) {
  const elemento = document.getElementById(idElemento);
  elemento.textContent = "";
  elemento.hidden = true;
}

// Prazo: a API manda "AAAA-MM-DD" e a tela mostra "DD/MM/AAAA".
// EXCEÇÃO (não está nas aulas): split separa o texto nos "-".
function formatarData(texto) {
  if (!texto) {
    return "Sem prazo";
  }
  const partes = texto.split("-");
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

// Criação, atualização, comentários e histórico: a API manda a data em UTC (ex: "2026-11-30T23:15:00Z").
// EXCEÇÃO (não está nas aulas): new Date(...).toLocaleString converte para o horário de Brasília.
function formatarDataHora(texto) {
  if (!texto) {
    return "-";
  }
  return new Date(texto).toLocaleString("pt-BR");
}

window.addEventListener("DOMContentLoaded", iniciarTela);
