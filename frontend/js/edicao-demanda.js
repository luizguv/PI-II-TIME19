/*
  Autor: Luiz Gustavo Urias Vieira
  Componente: Projeto Integrador II - PUC-Campinas
  Descrição: Tela de Edição de Demandas integrada à API (sessão, Oracle e regras do servidor)
*/

// Elementos do formulário
const demandForm = document.getElementById("demandForm");
const formMessage = document.getElementById("formMessage");
const holidayMessage = document.getElementById("holidayMessage");
const submitButton = demandForm.querySelector("button[type=submit]");

const titleInput = document.getElementById("title");
const descriptionInput = document.getElementById("description");
const typeInput = document.getElementById("type");
const priorityInput = document.getElementById("priority");
const projectInput = document.getElementById("project");
const responsibleInput = document.getElementById("responsible");
const statusInput = document.getElementById("status");
const deadlineInput = document.getElementById("deadline");

// O ID da demanda vem da URL: edicao-demanda.html?id=5
const demandId = new URLSearchParams(window.location.search).get("id");

// Guarda a demanda como veio do banco, para comparar no envio
let demandaAtual = null;
// Evita que a resposta de uma consulta antiga de feriado apague a mais nova
let versaoFeriado = 0;

// Data de hoje no fuso de São Paulo, no formato AAAA-MM-DD
function hoje() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

// Preenche um select com uma lista de opções { valor, texto }
function preencherSelect(select, opcoes) {
  select.replaceChildren(...opcoes.map(o => new Option(o.texto, o.valor)));
}

// Aviso de feriado enquanto o usuário escolhe a data (o servidor também bloqueia)
async function verificarFeriado() {
  const versao = ++versaoFeriado;
  const data = deadlineInput.value;
  holidayMessage.textContent = "";
  if (!data) return;
  try {
    const { feriados } = await PI2.request("/feriados/" + data.slice(0, 4));
    if (versao !== versaoFeriado) return;
    const feriado = feriados.find(f => f.date === data);
    if (feriado) holidayMessage.textContent = `Escolha outra data: ${feriado.name} é feriado nacional.`;
  } catch (erro) {
    if (versao === versaoFeriado) holidayMessage.textContent = erro.message;
  }
}

// Carrega a demanda, os responsáveis do projeto e os status permitidos para o perfil
async function carregarTela() {
  submitButton.disabled = true;

  if (!/^\d+$/.test(demandId || "")) {
    PI2.message(formMessage, "Demanda inválida. Abra a edição pela tela de detalhes.");
    return;
  }

  document.getElementById("cancelarLink").href = "detalhes-demanda.html?id=" + demandId;

  // PI2.ready confirma a sessão; sem login, o api.js leva para a tela de login
  await PI2.ready;
  demandaAtual = await PI2.request("/demandas/" + demandId);

  // Quem pode editar é decidido pelo servidor (Membro e demandas encerradas não editam)
  if (!demandaAtual.permissoes || !demandaAtual.permissoes.podeEditar) {
    PI2.message(formMessage, "Você não pode editar esta demanda ou ela já está encerrada.");
    return;
  }

  // Projeto não muda depois da criação: mostra só o atual, bloqueado
  preencherSelect(projectInput, [{ valor: demandaAtual.projetoId, texto: demandaAtual.projetoNome }]);
  projectInput.disabled = true;

  // Responsáveis: só quem participa do projeto da demanda (vem do banco)
  const { responsaveis } = await PI2.request("/demandas/" + demandId + "/responsaveis");
  preencherSelect(responsibleInput, [
    { valor: "", texto: "Não atribuído" },
    ...responsaveis.map(u => ({ valor: u.id, texto: `${u.nome} (${u.perfil})` }))
  ]);

  // Status: o atual + as transições que este perfil pode fazer agora
  preencherSelect(statusInput, [demandaAtual.status, ...demandaAtual.permissoes.transicoesPermitidas]
    .map(s => ({ valor: s, texto: s })));

  // Coloca os valores atuais nos campos
  titleInput.value = demandaAtual.titulo;
  descriptionInput.value = demandaAtual.descricao;
  typeInput.value = demandaAtual.tipo;
  priorityInput.value = demandaAtual.prioridade;
  responsibleInput.value = demandaAtual.responsavelId ? String(demandaAtual.responsavelId) : "";
  statusInput.value = demandaAtual.status;
  deadlineInput.value = demandaAtual.prazoFinalizacao || "";

  submitButton.disabled = false;
}

// Salvar: valida no navegador e envia PUT /api/demandas/:id
demandForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  PI2.message(formMessage, "");

  const titulo = titleInput.value.trim();
  const descricao = descriptionInput.value.trim();
  const prazo = deadlineInput.value || null; // vazio = sem prazo (o prazo é opcional)

  if (titulo.length < 3 || titulo.length > 150) {
    PI2.message(formMessage, "O título deve ter entre 3 e 150 caracteres.");
    titleInput.focus();
    return;
  }
  if (descricao.length < 10 || descricao.length > 2000) {
    PI2.message(formMessage, "A descrição deve ter entre 10 e 2000 caracteres.");
    descriptionInput.focus();
    return;
  }
  // Só bloqueia data passada se o prazo foi alterado (manter um prazo antigo é permitido)
  if (prazo && prazo !== demandaAtual.prazoFinalizacao && prazo < hoje()) {
    PI2.message(formMessage, "O prazo não pode ser uma data passada.");
    deadlineInput.focus();
    return;
  }

  // O projeto não vai no envio: ele não pode ser alterado
  const dados = {
    titulo: titulo,
    descricao: descricao,
    tipo: typeInput.value,
    prioridade: priorityInput.value,
    responsavelId: responsibleInput.value ? Number(responsibleInput.value) : null,
    status: statusInput.value,
    prazoFinalizacao: prazo
  };

  submitButton.disabled = true;
  try {
    // O servidor valida permissões, transição de status e feriado, e grava o histórico
    await PI2.request("/demandas/" + demandId, { method: "PUT", body: JSON.stringify(dados) });
    window.location.assign("detalhes-demanda.html?id=" + demandId);
  } catch (erro) {
    PI2.message(formMessage, erro.message);
  } finally {
    submitButton.disabled = false;
  }
});

// Limpa a mensagem quando o usuário volta a mexer no formulário
demandForm.addEventListener("input", () => PI2.message(formMessage, ""));
deadlineInput.addEventListener("change", verificarFeriado);

carregarTela().catch(erro => PI2.message(formMessage, erro.message));