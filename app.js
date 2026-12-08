(() => {
  const STORAGE_KEY = "adquirencia-dashboard-v1";
  const viewNames = { inicio: "Visão geral", solicitacoes: "Solicitações", ranking: "Ranking & rotas", cadastros: "Base de cadastro", usuarios: "Usuários" };
  const roleNames = { supervisor: "Supervisor", support: "Suporte", manager: "Gerente", admin: "Administrador" };
  const statusNames = { pendente: "Aguardando suporte", aceita: "Aceita pelo suporte", processo: "Em processo", pronta: "Pronta", recusada: "Recusada", cancelada: "Cancelada" };
  const priorityHeaders = ["Vendedor", "Supervisor", "Código", "Nome Fantasia", "Cidade", "Bairro", "Frequência", "Dia Visita", "Visita Mês?", "Últ. Visita", "Próx. Visita", "Últ. Venda", "Dias", "Churn?", "Inad ADQ", "CPF/CNPJ", "Tem POS", "Mês Entrada", "Adquirente", "nov-25", "dez-25", "jan-26", "fev-26", "mar-26", "abr-26", "mai-26", "jun-26", "jul-26", "ago-26", "set-26", "out-26", "nov-26", "out-26_MP", "Débito", "Crédito", "PIX"];
  const cloudConfig = window.ADQUIRENCIA_CONFIG || {};
  const requiredHeaders = ["Vendedor", "Supervisor", "Código", "Nome Fantasia", "Adquirente"];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const today = new Date();
  const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const formatNumber = (value) => new Intl.NumberFormat("pt-BR").format(value || 0);
  const formatDate = (value) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(new Date(value));
  const formatDateTime = (value) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
  const durationLabel = (milliseconds) => {
    const minutes = Math.max(0, Math.floor(milliseconds / 60000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    return days ? `${days}d ${hours}h` : hours ? `${hours}h ${rest}min` : `${rest}min`;
  };
  const formatProtocol = (item) => {
    const year = new Date(item.requestedAt).getFullYear();
    const number = String(item.protocol || item.id || "000000").replace(/[^a-z0-9]/gi, "").slice(-8).toUpperCase();
    return `ADQ-${year}-${number.padStart(6, "0")}`;
  };

  async function apiRequest(action, payload = {}) {
    const response = await fetch("/.netlify/functions/api", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload })
    });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      console.error("A API retornou uma resposta que não pôde ser interpretada.", error);
      throw new Error("O servidor retornou uma resposta inválida. Tente novamente.");
    }
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Não foi possível concluir a operação.");
    if (!data || typeof data !== "object") throw new Error("O servidor retornou uma resposta inválida.");
    return data;
  }

  function holidayDates(year) {
    const easter = (() => {
      const a = year % 19, b = Math.floor(year / 100), c = year % 100;
      const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
      const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
      const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
      const m = Math.floor((a + 11 * h + 22 * l) / 451);
      const month = Math.floor((h + l - 7 * m + 114) / 31);
      const day = (h + l - 7 * m + 114) % 31 + 1;
      return new Date(year, month - 1, day);
    })();
    const fixed = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((value) => `${year}-${value}`);
    const goodFriday = new Date(easter);
    goodFriday.setDate(easter.getDate() - 2);
    const corpusChristi = new Date(easter);
    corpusChristi.setDate(easter.getDate() + 60);
    const configured = Array.isArray(cloudConfig.holidays) ? cloudConfig.holidays : [];
    return new Set([...fixed, goodFriday, corpusChristi].map((value) => typeof value === "string" ? value : `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`).concat(configured.filter((value) => String(value).startsWith(`${year}-`))));
  }

  function isBusinessDay(date) {
    return date.getDay() !== 0 && date.getDay() !== 6 && !holidayDates(date.getFullYear()).has(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
  }

  function businessDaysInMonth(year, month, throughDay) {
    const lastDay = throughDay ?? new Date(year, month + 1, 0).getDate();
    let total = 0;
    for (let day = 1; day <= lastDay; day += 1) if (isBusinessDay(new Date(year, month, day))) total += 1;
    return total;
  }

  function businessDayOrdinal(date) {
    return businessDaysInMonth(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function initialState() {
    return { requests: [], customers: [], importedAt: null, importHistory: [] };
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return initialState();
      const parsed = JSON.parse(saved);
      if (!parsed || !Array.isArray(parsed.requests) || !Array.isArray(parsed.customers)) throw new Error("Formato de dados inválido.");
      if (!Array.isArray(parsed.importHistory)) parsed.importHistory = [];
      try {
        const savedImportHistory = localStorage.getItem("adquirencia-import-history-v1");
        const importHistory = savedImportHistory ? JSON.parse(savedImportHistory) : null;
        if (Array.isArray(importHistory)) parsed.importHistory = importHistory;
      } catch (historyError) {
        console.error("Não foi possível carregar o histórico de importação.", historyError);
      }
      return parsed;
    } catch (error) {
      console.error("Não foi possível carregar os dados salvos.", error);
      showToast("Não foi possível ler os dados salvos neste navegador.", true);
      return initialState();
    }
  }

  let state = loadState();
  let cloudClient = null;
  let cloudUser = null;
  let appProfile = null;
  let cloudSyncStarted = false;
  let cloudSyncError = false;
  let cloudRefreshTimer = null;
  let cloudPollingTimer = null;
  let userRefreshTimer = null;
  let cloudRefreshInProgress = false;
  let cloudRefreshQueued = false;
  let cloudProfileCheckInProgress = false;
  let adminUsersLoading = false;
  let adminUsersReloadQueued = false;
  let adminUsers = [];
  let toastTimer;
  let customerPage = 1;
  const pageSize = 10;

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      console.error("Não foi possível salvar os dados no navegador.", error);
      showToast("Não foi possível salvar. O armazenamento do navegador pode estar cheio.", true);
      return false;
    }
  }

  function recordImportHistory(entry) {
    state.importHistory = [entry, ...(state.importHistory || [])].slice(0, 30);
    try {
      localStorage.setItem("adquirencia-import-history-v1", JSON.stringify(state.importHistory));
    } catch (error) {
      console.error("Não foi possível salvar o histórico de importação.", error);
      showToast("A operação foi registrada, mas o histórico não pôde ser salvo neste navegador.", true);
    }
    if (!cloudUser) saveState();
  }

  function showImportHistory() {
    const history = state.importHistory || [];
    $("#import-history-list").innerHTML = history.length ? history.map((entry) => {
      const isError = entry.result === "Falha";
      const details = Array.isArray(entry.details) ? entry.details : [];
      return `<div class="history-entry"><span class="history-marker${isError ? " history-marker-error" : ""}"></span><div><strong>${escapeHtml(entry.fileName || "Arquivo")} · ${escapeHtml(entry.result || "Importado")}</strong><small>${formatDateTime(entry.importedAt)} · ${escapeHtml(entry.mode || "—")} · ${formatNumber(entry.rows || 0)} registro(s)</small>${entry.message ? `<p>${escapeHtml(entry.message)}</p>` : ""}${details.length ? `<p>${details.map(escapeHtml).join("<br>")}</p>` : ""}</div></div>`;
    }).join("") : '<div class="empty-state">Nenhuma importação registrada neste navegador.</div>';
    $("#import-history-dialog").showModal();
  }

  function canManageUsers() {
    return Boolean(cloudUser && appProfile?.role === "admin");
  }

  function updateAccessUi() {
    const indicator = $("#data-mode-indicator");
    const footerNote = $("#storage-footer-note");
    const action = $("#auth-action");
    const currentProfile = $("#cloud-user");
    if (cloudUser && appProfile) {
      const syncLabel = cloudSyncError ? "Falha na sincronização" : "Neon · atualização automática";
      indicator.innerHTML = `<i></i> ${syncLabel}`;
      indicator.classList.remove("sync-live");
      indicator.classList.toggle("sync-fallback", !cloudSyncError);
      indicator.classList.toggle("sync-offline", cloudSyncError);
      footerNote.classList.remove("sync-live");
      footerNote.classList.toggle("sync-fallback", !cloudSyncError);
      footerNote.classList.toggle("sync-offline", cloudSyncError);
      indicator.title = cloudSyncError
        ? "A atualização falhou. O sistema tentará novamente automaticamente."
        : "Atualização automática periódica ativa.";
      currentProfile.textContent = `${appProfile.full_name} · ${appProfile.role}`;
      $("#sidebar-profile-name").textContent = appProfile.full_name;
      $("#sidebar-profile-mode").textContent = `Acesso ${appProfile.role}`;
      $("#import-notice-title").textContent = "Importação compartilhada com a equipe";
      $("#import-notice-text").textContent = "A planilha será enviada ao banco compartilhado e ficará disponível aos usuários autorizados. Os dados completos, incluindo CPF/CNPJ, são restritos ao suporte e à administração.";
      $("#storage-footer-note").textContent = cloudSyncError
        ? "Sincronização com falha · tentando novamente"
        : "Neon · atualização automática periódica";
      action.textContent = "Sair";
      action.hidden = false;
      currentProfile.hidden = false;
      $("#users-nav-link").hidden = !canManageUsers();
      $$("[data-open-request]").forEach((button) => { button.hidden = appProfile.role !== "supervisor"; });
      $("#import-file").disabled = !["admin", "support"].includes(appProfile.role);
      $("#customer-import-mode").disabled = !["admin", "support"].includes(appProfile.role);
    } else {
      indicator.innerHTML = "<i></i> Dados salvos neste navegador";
      indicator.classList.remove("sync-live", "sync-fallback", "sync-offline");
      footerNote.classList.remove("sync-live", "sync-fallback", "sync-offline");
      indicator.title = "Os dados deste modo ficam neste navegador.";
      currentProfile.textContent = "";
      $("#sidebar-profile-name").textContent = "Operação";
      $("#sidebar-profile-mode").textContent = "Painel local";
      $("#import-notice-title").textContent = "Importação local";
      $("#import-notice-text").textContent = "Neste modo, a planilha é lida e salva somente neste navegador. Para compartilhar os dados com a equipe, entre no painel conectado ao servidor.";
      $("#storage-footer-note").textContent = "Modo local · Dados neste navegador";
      currentProfile.hidden = true;
      $("#users-nav-link").hidden = true;
      action.hidden = false;
      action.textContent = "Entrar";
      $$("[data-open-request]").forEach((button) => { button.hidden = false; });
      $("#import-file").disabled = false;
      $("#customer-import-mode").disabled = false;
    }
    if (!canManageUsers() && $("#view-usuarios").classList.contains("active")) navigate("inicio");
  }

  function customerFromCloud(row, isPrivate = false) {
    const data = isPrivate && row.data && typeof row.data === "object" ? row.data : {};
    return {
      ...data,
      "Código": row.code,
      "Nome Fantasia": row.name,
      Vendedor: row.seller || "",
      Supervisor: row.supervisor || "",
      Cidade: row.city || "",
      Bairro: row.district || "",
      Adquirente: row.acquirer || "",
      "Próx. Visita": row.next_visit || ""
    };
  }

  async function loadCloudData() {
    if (!cloudClient || !cloudUser || !appProfile) return;
    const activeUserId = cloudUser.id;
    const [requestData, historyData, customerData] = await Promise.all([
      loadCloudCollection("requests", activeUserId),
      loadCloudCollection("history", activeUserId),
      loadCloudCollection("customers", activeUserId)
    ]);
    if (cloudUser?.id !== activeUserId) return;
    const historyByRequest = new Map();
    historyData.rows.forEach((row) => {
      const history = historyByRequest.get(row.request_id) || [];
      history.push({ fromStatus: row.from_status, toStatus: row.to_status, actor: row.actor_name, reason: row.reason, at: row.changed_at });
      historyByRequest.set(row.request_id, history);
    });
    state.requests = requestData.rows.map((row) => ({
      id: row.id,
      protocol: row.protocol,
      requestedAt: row.requested_at,
      acceptedAt: row.accepted_at,
      processingAt: row.processing_at,
      readyAt: row.ready_at,
      rejectedAt: row.rejected_at,
      rejectReason: row.reject_reason || "",
      status: row.status,
      code: row.customer_code,
      customer: row.customer_name,
      city: row.city || "",
      district: row.district || "",
      acquirer: row.acquirer,
      quantity: row.quantity,
      seller: row.seller_name,
      supervisor: row.supervisor_name,
      supervisorId: row.supervisor_id,
      note: row.note || "",
      history: historyByRequest.get(row.id) || []
    }));
    state.importedAt = customerData.importedAt || null;
    state.customers = customerData.rows.map((row) => customerFromCloud(row, ["admin", "support"].includes(appProfile.role)));
    refresh();
  }

  async function loadCloudCollection(collection, activeUserId) {
    const rows = [];
    let offset = 0;
    let importedAt = null;
    do {
      const page = await apiRequest("load-data", { collection, offset });
      if (cloudUser?.id !== activeUserId) return { rows: [], importedAt: null };
      rows.push(...page.rows);
      if (collection === "customers" && offset === 0) importedAt = page.importedAt;
      offset = page.nextOffset;
    } while (offset !== null);
    return { rows, importedAt };
  }

  function scheduleCloudRefresh() {
    if (!cloudUser || !appProfile) return;
    clearTimeout(cloudRefreshTimer);
    cloudRefreshTimer = setTimeout(() => {
      cloudRefreshTimer = null;
      void refreshCloudData();
    }, 300);
  }

  async function refreshCloudData() {
    if (!cloudUser || !appProfile) return;
    if (cloudRefreshInProgress) {
      cloudRefreshQueued = true;
      return;
    }
    cloudRefreshInProgress = true;
    const activeUserId = cloudUser.id;
    try {
      await loadCloudData();
      if (cloudUser?.id !== activeUserId) return;
      const recovered = cloudSyncError;
      cloudSyncError = false;
      updateAccessUi();
      if (recovered) showToast("Sincronização restabelecida.");
    } catch (error) {
      if (cloudUser?.id !== activeUserId) return;
      console.error("Falha ao atualizar dados compartilhados.", error);
      const firstFailure = !cloudSyncError;
      cloudSyncError = true;
      updateAccessUi();
      if (firstFailure) showToast("Falha na sincronização. O sistema tentará novamente automaticamente.", true);
    } finally {
      cloudRefreshInProgress = false;
      if (cloudRefreshQueued) {
        cloudRefreshQueued = false;
        scheduleCloudRefresh();
      }
    }
  }

  function stopCloudSynchronization() {
    clearTimeout(cloudRefreshTimer);
    clearInterval(cloudPollingTimer);
    cloudRefreshTimer = null;
    cloudPollingTimer = null;
    cloudRefreshQueued = false;
    cloudSyncError = false;
    cloudSyncStarted = false;
  }

  function startCloudSynchronization() {
    if (!cloudClient || !cloudUser || !appProfile || cloudSyncStarted) return;
    cloudSyncStarted = true;
    updateAccessUi();
    scheduleCloudRefresh();
    cloudPollingTimer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshCloudData();
        void verifyCloudProfile();
        if (appProfile?.role === "admin" && $("#view-usuarios").classList.contains("active")) scheduleAdminUsersRefresh();
      }
    }, 60_000);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshCloudData();
      void verifyCloudProfile();
    }
  });

  async function verifyCloudProfile() {
    if (!cloudClient || !cloudUser || !appProfile || cloudProfileCheckInProgress) return;
    cloudProfileCheckInProgress = true;
    try {
      const result = await apiRequest("session");
      if (!result.profile?.active) {
        await connectCloudSession(null);
        showToast("Seu acesso ao painel foi desativado pela administração.", true);
        return;
      }
      if (result.profile.role !== appProfile.role || result.profile.full_name !== appProfile.full_name || result.profile.must_change_password !== appProfile.must_change_password) {
        appProfile = result.profile;
        cloudUser.must_change_password = result.profile.must_change_password;
        updateAccessUi();
        scheduleCloudRefresh();
        if (result.profile.must_change_password && !$("#first-login-password-dialog").open) $("#first-login-password-dialog").showModal();
        if (result.profile.role === "admin") scheduleAdminUsersRefresh();
      }
    } catch (error) {
      console.error("Falha ao verificar o perfil da sessão atual.", error);
    } finally {
      cloudProfileCheckInProgress = false;
    }
  }

  async function connectCloudSession(session) {
    if (!session) {
      stopCloudSynchronization();
      if ($("#first-login-password-dialog").open) $("#first-login-password-dialog").close();
      if ($("#user-dialog").open) $("#user-dialog").close();
      cloudUser = null;
      appProfile = null;
      state = loadState();
      refresh();
      updateAccessUi();
      return;
    }
    const user = session.user || {
      id: session.profile.id,
      email: session.profile.email,
      must_change_password: session.profile.must_change_password
    };
    const profile = session.profile;
    if (cloudUser?.id === user.id && appProfile) {
      appProfile = profile;
      cloudUser = user;
      updateAccessUi();
      if (user.must_change_password === true) {
        if (!$("#first-login-password-dialog").open) $("#first-login-password-dialog").showModal();
        return;
      }
      startCloudSynchronization();
      return;
    }
    stopCloudSynchronization();
    cloudUser = user;
    appProfile = profile;
    state = loadState();
    refresh();
    try {
      if (cloudUser?.id !== user.id) return;
      if (user.must_change_password === true) {
        state = initialState();
        refresh();
        updateAccessUi();
        $("#auth-dialog").close();
        $("#first-login-password-dialog").showModal();
        return;
      }
      await loadCloudData();
      if (cloudUser?.id !== user.id) return;
      updateAccessUi();
      startCloudSynchronization();
      if ($("#first-login-password-dialog").open) $("#first-login-password-dialog").close();
      $("#auth-dialog").close();
      showToast(`Conectado como ${appProfile.full_name}.`);
    } catch (error) {
      if (cloudUser?.id !== user.id) return;
      console.error("Falha ao carregar o perfil ou os dados compartilhados.", error);
      $("#auth-error").textContent = error.message || "Não foi possível carregar o perfil. Confira o cadastro e as permissões no banco.";
      if (!$("#auth-dialog").open) $("#auth-dialog").showModal();
      try {
        await apiRequest("logout");
      } catch (logoutError) {
        console.error("Não foi possível encerrar a sessão após falha ao carregar o painel.", logoutError);
      }
      stopCloudSynchronization();
      cloudUser = null;
      appProfile = null;
      state = loadState();
      refresh();
      updateAccessUi();
    }
  }

  async function initializeCloud() {
    cloudClient = {};
    $("#auth-description").textContent = "Entre para sincronizar solicitações, cadastro e indicadores com sua equipe.";
    $("#auth-action").hidden = false;
    try {
      const result = await apiRequest("session");
      if (result.profile) {
        await connectCloudSession({
          user: {
            id: result.profile.id,
            email: result.profile.email,
            must_change_password: result.profile.must_change_password
          },
          profile: result.profile
        });
      } else {
        updateAccessUi();
        $("#auth-dialog").showModal();
      }
    } catch (error) {
      console.error("Não foi possível conectar à API do painel.", error);
      $("#auth-error").textContent = "O acesso compartilhado não está disponível. Confirme se o site está publicado no Netlify e tente novamente.";
      updateAccessUi();
    }
  }

  async function insertCloudRequest(request) {
    const result = await apiRequest("create-request", {
      code: request.code,
      customer: request.customer,
      acquirer: request.acquirer,
      quantity: request.quantity,
      seller: request.seller,
      note: request.note
    });
    request.id = result.request.id;
    request.protocol = result.request.protocol;
    request.requestedAt = result.request.requested_at;
  }

  async function changeCloudRequestStatus(request, status, reason = "") {
    const result = await apiRequest("change-request-status", { id: request.id, status, reason });
    request.acceptedAt = result.request.accepted_at;
    request.processingAt = result.request.processing_at;
    request.readyAt = result.request.ready_at;
    request.rejectedAt = result.request.rejected_at;
  }

  async function saveCloudCustomers(customers, replaceBase) {
    if (!["admin", "support"].includes(appProfile?.role)) throw new Error("Apenas administração e suporte podem importar a base compartilhada.");
    const rows = customers.map((customer) => ({
      code: String(customer["Código"] || "").trim(),
      name: String(customer["Nome Fantasia"] || "").trim(),
      seller: String(customer.Vendedor || "").trim(),
      supervisor: String(customer.Supervisor || "").trim(),
      city: String(customer.Cidade || "").trim(),
      district: String(customer.Bairro || "").trim(),
      acquirer: String(customer.Adquirente || "").trim(),
      next_visit: String(customer["Próx. Visita"] || "").trim(),
      data: customer
    }));
    const start = await apiRequest("import-start", { mode: replaceBase ? "replace" : "merge" });
    try {
      const batchSize = 75;
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        await apiRequest("import-batch", { importId: start.importId, rows: rows.slice(offset, offset + batchSize) });
      }
      await apiRequest("import-complete", { importId: start.importId });
    } catch (error) {
      try {
        await apiRequest("import-abort", { importId: start.importId });
      } catch (abortError) {
        console.error("Não foi possível descartar os dados temporários da importação.", abortError);
      }
      throw error;
    }
  }

  function showToast(message, isError = false) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3500);
  }

  function selectedMonth() {
    return $("#dashboard-month").value || monthKey(today);
  }

  function analyticsRequests() {
    const start = $("#filter-start-date").value;
    const end = $("#filter-end-date").value;
    const filters = {
      supervisor: normalize($("#filter-supervisor").value),
      seller: normalize($("#filter-seller").value),
      city: normalize($("#filter-city").value),
      district: normalize($("#filter-district").value),
      acquirer: $("#filter-acquirer").value,
      status: $("#filter-status").value
    };
    return state.requests.filter((item) => {
      const date = new Date(item.requestedAt);
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      return (!start || dateKey >= start) && (!end || dateKey <= end)
        && (!filters.supervisor || normalize(item.supervisor) === filters.supervisor)
        && (!filters.seller || normalize(item.seller) === filters.seller)
        && (!filters.city || normalize(item.city) === filters.city)
        && (!filters.district || normalize(item.district) === filters.district)
        && (!filters.acquirer || item.acquirer === filters.acquirer)
        && (!filters.status || item.status === filters.status);
    });
  }

  function populateFilterSelect(id, values, allLabel) {
    const select = $(`#${id}`);
    const selected = select.value;
    const unique = [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    select.innerHTML = `<option value="">${allLabel}</option>${unique.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("")}`;
    if (unique.includes(selected)) select.value = selected;
  }

  function renderAnalyticsFilterOptions() {
    const customers = state.customers;
    const requests = state.requests;
    populateFilterSelect("filter-supervisor", [...customers.map((item) => item.Supervisor), ...requests.map((item) => item.supervisor)], "Todos");
    populateFilterSelect("filter-seller", [...customers.map((item) => item.Vendedor), ...requests.map((item) => item.seller)], "Todos");
    populateFilterSelect("filter-city", [...customers.map((item) => item.Cidade), ...requests.map((item) => item.city)], "Todas");
    populateFilterSelect("filter-district", [...customers.map((item) => item.Bairro), ...requests.map((item) => item.district)], "Todos");
  }

  function monthDate(value) {
    const [year, month] = value.split("-").map(Number);
    return new Date(year, month - 1, 1);
  }

  function requestsForMonth(key) {
    return analyticsRequests().filter((item) => monthKey(new Date(item.requestedAt)) === key);
  }

  function itemsForComparablePeriod(items, selectedKey, periodKey = selectedKey) {
    if (selectedKey !== monthKey(today)) return items;
    const [year, month] = periodKey.split("-").map(Number);
    const workdayLimit = businessDayOrdinal(today);
    return items.filter((item) => businessDayOrdinal(new Date(item.requestedAt)) <= Math.min(workdayLimit, businessDaysInMonth(year, month - 1)));
  }

  function machineCount(items) {
    return items.reduce((total, item) => total + Number(item.quantity || 0), 0);
  }

  function averageElapsed(items, endField) {
    const durations = items.filter((item) => item[endField]).map((item) => new Date(item[endField]) - new Date(item.requestedAt)).filter((value) => value >= 0);
    return durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null;
  }

  function projection(items, key) {
    const month = monthDate(key);
    const totalWorkdays = businessDaysInMonth(month.getFullYear(), month.getMonth());
    const now = new Date();
    const elapsed = key === monthKey(now) ? businessDaysInMonth(now.getFullYear(), now.getMonth(), now.getDate()) : key < monthKey(now) ? totalWorkdays : 0;
    return elapsed ? Math.round(machineCount(items) / elapsed * totalWorkdays) : 0;
  }

  function aggregate(items, groupKey) {
    const groups = new Map();
    items.forEach((item) => {
      const name = String(item[groupKey] || "Não informado").trim() || "Não informado";
      const current = groups.get(name) || { name, total: 0, requests: 0, supervisors: new Set(), sellers: new Set(), statuses: { pendente: 0, aceita: 0, processo: 0, pronta: 0, recusada: 0, cancelada: 0 } };
      current.total += Number(item.quantity || 0);
      current.requests += 1;
      current.statuses[item.status] = (current.statuses[item.status] || 0) + Number(item.quantity || 0);
      if (item.supervisor) current.supervisors.add(item.supervisor);
      if (item.seller) current.sellers.add(item.seller);
      groups.set(name, current);
    });
    return [...groups.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"));
  }

  function renderDashboard() {
    const key = selectedMonth();
    const items = requestsForMonth(key);
    const prev = monthDate(key);
    prev.setMonth(prev.getMonth() - 1);
    const previousKey = monthKey(prev);
    const quantity = machineCount(items);
    const forecast = projection(items, key);
    const daysInMonth = businessDaysInMonth(monthDate(key).getFullYear(), monthDate(key).getMonth());
    const now = new Date();
    const elapsed = key === monthKey(now) ? businessDaysInMonth(now.getFullYear(), now.getMonth(), now.getDate()) : key < monthKey(now) ? daysInMonth : 0;
    $("#metric-machines").textContent = formatNumber(quantity);
    $("#metric-machines-note").textContent = key === monthKey(now) ? "solicitadas até hoje" : "no período selecionado";
    $("#metric-projection").textContent = formatNumber(forecast);
    $("#projection-rate").textContent = `${elapsed ? Math.round(elapsed / daysInMonth * 100) : 0}% dos dias úteis`;
    $("#metric-progress").textContent = formatNumber(machineCount(items.filter((item) => item.status === "processo")));
    $("#metric-ready").textContent = formatNumber(machineCount(items.filter((item) => item.status === "pronta")));
    $("#metric-pending").textContent = formatNumber(machineCount(items.filter((item) => item.status === "pendente")));
    $("#metric-accepted").textContent = formatNumber(machineCount(items.filter((item) => item.status === "aceita")));
    $("#metric-rejected").textContent = formatNumber(machineCount(items.filter((item) => item.status === "recusada")));
    const averageAcceptance = averageElapsed(items, "acceptedAt");
    const averageCompletion = averageElapsed(items, "readyAt");
    $("#metric-average-time").textContent = averageAcceptance === null && averageCompletion === null ? "—" : `${averageAcceptance === null ? "—" : durationLabel(averageAcceptance)} / ${averageCompletion === null ? "—" : durationLabel(averageCompletion)}`;
    $("#metric-average-time").title = `Solicitação até aceite: ${averageAcceptance === null ? "sem dados" : durationLabel(averageAcceptance)}. Solicitação até conclusão: ${averageCompletion === null ? "sem dados" : durationLabel(averageCompletion)}.`;
    $("#chart-month-label").textContent = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" }).format(monthDate(key)).toUpperCase();
    $("#chart-total").textContent = `${formatNumber(quantity)} máquinas no período`;
    const periodCaption = key === monthKey(today) ? `Comparação até o ${businessDayOrdinal(today)}º dia útil nos dois meses` : "Variação em relação ao mês anterior";
    $("#route-growth-caption").textContent = periodCaption;
    renderChart(items, key);
    renderQueue();
    renderSupervisorPreview(items);
    renderGrowthPreview(itemsForComparablePeriod(items, key), itemsForComparablePeriod(requestsForMonth(previousKey), key, previousKey));
    renderOperationAlerts(items, key);
    renderOpportunityMetrics();
  }

  function filteredCustomersForAnalytics() {
    const supervisor = normalize($("#filter-supervisor").value);
    const seller = normalize($("#filter-seller").value);
    const city = normalize($("#filter-city").value);
    const district = normalize($("#filter-district").value);
    const acquirer = $("#filter-acquirer").value;
    return state.customers.filter((customer) => (!supervisor || normalize(customer.Supervisor) === supervisor)
      && (!seller || normalize(customer.Vendedor) === seller)
      && (!city || normalize(customer.Cidade) === city)
      && (!district || normalize(customer.Bairro) === district)
      && (!acquirer || customer.Adquirente === acquirer));
  }

  function renderOpportunityMetrics() {
    const customers = filteredCustomersForAnalytics();
    const noPos = customers.filter((customer) => !isAffirmative(customer["Tem POS"])).length;
    const stale = customers.filter((customer) => !String(customer["Últ. Venda"] || "").trim() || (Number(String(customer.Dias || "").replace(",", ".")) >= 30)).length;
    const churn = customers.filter((customer) => isAffirmative(customer["Churn?"])).length;
    const delinquent = customers.filter((customer) => isAffirmative(customer["Inad ADQ"])).length;
    $("#opportunity-metrics").innerHTML = [
      [noPos, "Sem POS"],
      [stale, "Sem movimentação¹"],
      [churn, "Com churn"],
      [delinquent, "Inadimplência ADQ"]
    ].map(([value, label]) => `<div class="opportunity-metric"><strong>${formatNumber(value)}</strong><span>${label}</span></div>`).join("");
  }

  function renderOperationAlerts(items, key) {
    const now = Date.now();
    const alerts = [];
    items.filter((item) => item.status === "pendente" && now - new Date(item.requestedAt) >= 24 * 60 * 60 * 1000)
      .forEach((item) => alerts.push({ critical: true, text: `${formatProtocol(item)} aguarda aceite há mais de 24 horas.` }));
    items.filter((item) => item.status === "processo" && now - new Date(item.processingAt || item.requestedAt) >= 48 * 60 * 60 * 1000)
      .forEach((item) => alerts.push({ critical: true, text: `${formatProtocol(item)} está em processo há mais de 48 horas.` }));
    const sellers = new Set(filteredCustomersForAnalytics().map((item) => String(item.Vendedor || "").trim()).filter(Boolean));
    const activeSellers = new Set(items.map((item) => item.seller));
    [...sellers].filter((seller) => !activeSellers.has(seller)).slice(0, 5)
      .forEach((seller) => alerts.push({ critical: false, text: `${seller} ainda não registrou solicitações neste período.` }));
    const previousDate = monthDate(key);
    previousDate.setMonth(previousDate.getMonth() - 1);
    growthData(itemsForComparablePeriod(requestsForMonth(key), key), itemsForComparablePeriod(requestsForMonth(monthKey(previousDate)), key, monthKey(previousDate)))
      .filter((route) => route.delta !== null && route.delta < 0).slice(0, 5)
      .forEach((route) => alerts.push({ critical: false, text: `${route.name} apresenta queda de ${Math.abs(Math.round(route.delta))}% em relação ao período anterior.` }));
    $("#alert-count").textContent = formatNumber(alerts.length);
    $("#operation-alerts").innerHTML = alerts.length
      ? alerts.slice(0, 8).map((alert) => `<div class="alert-item${alert.critical ? " alert-danger" : ""}">${escapeHtml(alert.text)}</div>`).join("")
      : '<div class="empty-state">Nenhum alerta para os filtros e período selecionados.</div>';
  }

  function renderChart(items, key) {
    const month = monthDate(key);
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const perDay = new Map();
    items.forEach((item) => {
      const day = new Date(item.requestedAt).getDate();
      perDay.set(day, (perDay.get(day) || 0) + Number(item.quantity || 0));
    });
    const max = Math.max(1, ...perDay.values());
    const step = days > 20 ? 3 : days > 12 ? 2 : 1;
    const html = [];
    for (let day = 1; day <= days; day += step) {
      const value = perDay.get(day) || 0;
      const isToday = key === monthKey(today) && day === today.getDate();
      html.push(`<div class="bar-item" title="${day}/${month.getMonth() + 1}: ${formatNumber(value)} máquinas"><i class="bar${isToday ? " today" : ""}" style="height:${value ? Math.max(5, value / max * 100) : 2}%"></i><span>${day}</span></div>`);
    }
    $("#monthly-chart").innerHTML = html.join("");
  }

  function renderQueue() {
    const items = [...state.requests].sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt));
    const pending = items.filter((item) => item.status === "pendente");
    $("#pending-count").textContent = formatNumber(pending.length);
    const queue = items.slice(0, 4);
    $("#queue-preview").innerHTML = queue.length ? queue.map((item) => `<div class="queue-item"><span class="queue-initial">${escapeHtml((item.customer || item.code || "?").slice(0, 2).toUpperCase())}</span><div class="queue-copy"><strong>${escapeHtml(item.customer || "Cliente sem nome")}</strong><small>${escapeHtml(formatProtocol(item))} · ${escapeHtml(item.seller)} · ${formatDateTime(item.requestedAt)}</small></div><div class="queue-meta"><strong>${formatNumber(item.quantity)} ${Number(item.quantity) === 1 ? "máquina" : "máquinas"}</strong><small>${escapeHtml(statusNames[item.status] || "Aguardando suporte")}</small></div></div>`).join("") : '<div class="empty-state">Nenhuma solicitação registrada ainda.</div>';
  }

  function renderSupervisorPreview(items) {
    const groups = aggregate(items, "supervisor").slice(0, 4);
    const max = Math.max(1, ...groups.map((item) => item.total));
    $("#supervisor-preview").innerHTML = groups.length ? groups.map((item, index) => `<div class="mini-rank-row"><span class="rank-number">${String(index + 1).padStart(2, "0")}</span><span class="rank-person" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span><span class="rank-track"><i style="width:${item.total / max * 100}%"></i></span><span class="rank-total">${formatNumber(item.total)}</span></div>`).join("") : '<div class="empty-state">Sem dados neste período.</div>';
  }

  function growthData(current, previous) {
    const currentGroups = new Map(aggregate(current, "seller").map((item) => [item.name, item]));
    const previousGroups = new Map(aggregate(previous, "seller").map((item) => [item.name, item]));
    filteredCustomersForAnalytics().forEach((customer) => {
      const name = String(customer.Vendedor || "").trim();
      if (!name) return;
      if (!currentGroups.has(name)) currentGroups.set(name, { name, total: 0, requests: 0, supervisors: new Set(), sellers: new Set([name]), statuses: { pendente: 0, aceita: 0, processo: 0, pronta: 0, recusada: 0, cancelada: 0 } });
      if (!previousGroups.has(name)) previousGroups.set(name, { name, total: 0, requests: 0, supervisors: new Set(), sellers: new Set([name]), statuses: { pendente: 0, aceita: 0, processo: 0, pronta: 0, recusada: 0, cancelada: 0 } });
      if (customer.Supervisor) {
        currentGroups.get(name).supervisors.add(customer.Supervisor);
        previousGroups.get(name).supervisors.add(customer.Supervisor);
      }
    });
    const names = new Set([...currentGroups.keys(), ...previousGroups.keys()]);
    return [...names].map((name) => {
      const currentTotal = currentGroups.get(name)?.total || 0;
      const previousTotal = previousGroups.get(name)?.total || 0;
      const delta = previousTotal ? (currentTotal - previousTotal) / previousTotal * 100 : null;
      return { name, currentTotal, previousTotal, currentStatuses: currentGroups.get(name)?.statuses || {}, previousStatuses: previousGroups.get(name)?.statuses || {}, delta, supervisor: currentGroups.get(name)?.supervisors.values().next().value || previousGroups.get(name)?.supervisors.values().next().value || "—" };
    }).sort((a, b) => (b.delta ?? (b.currentTotal ? 10000 : 0)) - (a.delta ?? (a.currentTotal ? 10000 : 0)) || b.currentTotal - a.currentTotal);
  }

  function renderGrowthPreview(current, previous) {
    const groups = growthData(current, previous).slice(0, 4);
    $("#route-growth-preview").innerHTML = groups.length ? groups.map((item) => {
      const style = item.delta === null ? " neutral" : item.delta > 0 ? "" : item.delta < 0 ? " negative" : " neutral";
      const label = item.delta === null ? item.currentTotal ? "Nova rota" : "Sem volume" : `${item.delta > 0 ? "+" : ""}${Math.round(item.delta)}%`;
      return `<div class="growth-row"><div><span class="growth-name">${escapeHtml(item.name)}</span><span class="growth-note">${formatNumber(item.previousTotal)} → ${formatNumber(item.currentTotal)} máquinas</span></div><span class="growth-change${style}">${label}</span></div>`;
    }).join("") : '<div class="empty-state">Sem dados para comparar as rotas.</div>';
  }

  function renderRequests() {
    const items = filteredRequests();
    const nextPendingId = [...state.requests].filter((item) => item.status === "pendente").sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt))[0]?.id;
    const canManageRequests = !cloudUser || ["support", "admin"].includes(appProfile?.role);
    $("#requests-table").innerHTML = items.length ? items.map((item) => {
      const initials = (item.customer || item.code || "?").split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
      const isOldestPending = item.id === nextPendingId;
      const action = !canManageRequests ? '<span class="request-owner-note">Ação do suporte</span>' : item.status === "pendente" ? isOldestPending ? `<button class="row-action" data-action="accept" data-id="${escapeHtml(item.id)}">Aceitar pedido</button><button class="row-action row-action-danger" data-action="reject" data-id="${escapeHtml(item.id)}">Recusar</button>` : '<button class="row-action" disabled>Aguardando anterior</button>' : item.status === "aceita" ? `<button class="row-action" data-action="start" data-id="${escapeHtml(item.id)}">Iniciar processo</button>` : item.status === "processo" ? `<button class="row-action" data-action="ready" data-id="${escapeHtml(item.id)}">Marcar pronta</button><button class="row-action row-action-danger" data-action="reject" data-id="${escapeHtml(item.id)}">Recusar</button>` : item.status === "recusada" ? `<span class="request-owner-note" title="${escapeHtml(item.rejectReason || "")}">Recusada: ${escapeHtml(item.rejectReason || "sem motivo")}</span>` : '<button class="row-action" disabled>✓ Concluída</button>';
      const waiting = item.acceptedAt ? durationLabel(new Date(item.acceptedAt) - new Date(item.requestedAt)) : durationLabel(Date.now() - new Date(item.requestedAt));
      return `<tr><td><strong>${escapeHtml(formatProtocol(item))}</strong></td><td><div class="client-cell"><span class="client-avatar">${escapeHtml(initials)}</span><span class="client-name"><strong>${escapeHtml(item.customer || "Cliente sem nome")}</strong><small>Cód. ${escapeHtml(item.code || "—")}</small></span></div></td><td><span class="acquirer-tag">${escapeHtml(item.acquirer)}</span></td><td><strong>${escapeHtml(item.seller)}</strong><br><span style="color:#9aa3b1;font-size:8px">${escapeHtml(item.supervisor)}</span></td><td>${escapeHtml([item.city, item.district].filter(Boolean).join(" / ") || "—")}</td><td><strong>${formatNumber(item.quantity)}</strong></td><td>${formatDateTime(item.requestedAt)}</td><td>${escapeHtml(waiting)}</td><td><span class="status-label status-${escapeHtml(item.status)}">${escapeHtml(statusNames[item.status] || "Aguardando suporte")}</span></td><td>${action}<button class="row-action" data-action="history" data-id="${escapeHtml(item.id)}">Histórico</button></td></tr>`;
    }).join("") : '<tr><td colspan="10"><div class="empty-state">Nenhuma solicitação encontrada.</div></td></tr>';
    $("#request-table-footer").textContent = `${formatNumber(items.length)} ${items.length === 1 ? "solicitação" : "solicitações"} · Fila ordenada da mais antiga para a mais recente`;
  }

  function filteredRequests() {
    const query = normalize($("#request-search").value);
    const status = $("#request-status-filter").value;
    const acquirer = $("#request-acquirer-filter").value;
    return [...analyticsRequests()].filter((item) => {
      const matchesQuery = !query || normalize([formatProtocol(item), item.code, item.customer, item.seller, item.supervisor, item.city, item.district].join(" ")).includes(query);
      return matchesQuery && (!status || item.status === status) && (!acquirer || item.acquirer === acquirer);
    }).sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt));
  }

  function renderRanking() {
    const key = $("#ranking-month").value || monthKey(today);
    const items = requestsForMonth(key);
    const previousDate = monthDate(key);
    previousDate.setMonth(previousDate.getMonth() - 1);
    const previous = requestsForMonth(monthKey(previousDate));
    const supervisors = aggregate(items, "supervisor");
    const sellers = aggregate(items, "seller");
    const currentPeriod = itemsForComparablePeriod(items, key);
    const previousPeriod = itemsForComparablePeriod(previous, key, monthKey(previousDate));
    const growth = growthData(currentPeriod, previousPeriod);
    const comparableRoutes = growth.filter((item) => item.delta !== null);
    const average = comparableRoutes.length ? comparableRoutes.reduce((sum, item) => sum + item.delta, 0) / comparableRoutes.length : null;
    $("#ranking-total").textContent = formatNumber(machineCount(items));
    $("#ranking-supervisors").textContent = formatNumber(supervisors.length);
    $("#ranking-sellers").textContent = formatNumber(sellers.length);
    $("#ranking-growth").textContent = average !== null ? `${average > 0 ? "+" : ""}${Math.round(average)}%` : "—";
    const comparisonCaption = key === monthKey(today) ? `Mês até dia ${today.getDate()} vs. mesmo período anterior` : "Mês completo vs. mês anterior";
    $("#ranking-growth-note").textContent = comparisonCaption;
    $("#ranking-route-caption").textContent = comparisonCaption;
    drawRankingTable("#supervisor-ranking-table", supervisors, "supervisor");
    drawRankingTable("#seller-ranking-table", sellers, "seller");
    $("#route-growth-table").innerHTML = growth.length ? growth.map((item) => {
      const changeClass = item.delta === null ? "growth-flat" : item.delta > 0 ? "growth-up" : item.delta < 0 ? "growth-down" : "growth-flat";
      const change = item.delta === null ? item.currentTotal ? "Nova rota" : "Sem volume" : `${item.delta > 0 ? "+" : ""}${Math.round(item.delta)}%`;
      const base = routeCustomerStats(item.name);
      const currentRequests = analyticsRequests().filter((request) => request.seller === item.name && monthKey(new Date(request.requestedAt)) === key);
      const forecast = projection(currentRequests, key);
      return `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td>${escapeHtml(item.supervisor)}</td><td>${formatNumber(base.clients)}</td><td>${formatNumber(base.withPos)}</td><td><strong>${formatNumber(item.currentTotal)}</strong></td><td>${formatNumber(item.currentStatuses.pronta || 0)}</td><td>${formatNumber(forecast)}</td><td class="${changeClass}">${change}</td><td>${formatNumber(base.churn)}</td><td>${formatNumber(base.delinquent)}</td><td>${formatNumber(base.noMovement)}</td></tr>`;
    }).join("") : '<tr><td colspan="11"><div class="empty-state">Sem dados para comparar.</div></td></tr>';
    renderSupportPerformance();
    renderMonthlyReport();
  }

  function renderSupportPerformance() {
    const agents = new Map();
    analyticsRequests().forEach((request) => {
      (request.history || []).forEach((entry) => {
        if (!["aceita", "pronta"].includes(entry.toStatus)) return;
        const name = String(entry.actor || "Suporte").trim() || "Suporte";
        const metrics = agents.get(name) || { accepted: 0, completed: 0, acceptanceTimes: [], completionTimes: [] };
        if (entry.toStatus === "aceita") {
          metrics.accepted += 1;
          const elapsed = new Date(entry.at) - new Date(request.requestedAt);
          if (elapsed >= 0) metrics.acceptanceTimes.push(elapsed);
        }
        if (entry.toStatus === "pronta") {
          metrics.completed += 1;
          const elapsed = new Date(entry.at) - new Date(request.requestedAt);
          if (elapsed >= 0) metrics.completionTimes.push(elapsed);
        }
        agents.set(name, metrics);
      });
    });
    const rows = [...agents.entries()].sort((a, b) => b[1].completed - a[1].completed || b[1].accepted - a[1].accepted);
    $("#support-performance-table").innerHTML = rows.length ? rows.map(([name, data]) => {
      const average = (values) => values.length ? durationLabel(values.reduce((sum, value) => sum + value, 0) / values.length) : "—";
      return `<tr><td><strong>${escapeHtml(name)}</strong></td><td>${formatNumber(data.accepted)}</td><td>${formatNumber(data.completed)}</td><td>${average(data.acceptanceTimes)}</td><td>${average(data.completionTimes)}</td></tr>`;
    }).join("") : '<tr><td colspan="5"><div class="empty-state">Ainda não há movimentações de suporte no período filtrado.</div></td></tr>';
  }

  function drawRankingTable(selector, groups, type) {
    const max = Math.max(1, ...groups.map((item) => item.total));
    $(selector).innerHTML = groups.length ? groups.map((item, index) => {
      const requestItems = analyticsRequests().filter((request) => request[type] === item.name && monthKey(new Date(request.requestedAt)) === ($("#ranking-month").value || monthKey(today)));
      const forecast = formatNumber(projection(requestItems, $("#ranking-month").value || monthKey(today)));
      const rank = `<td><span class="rank-medal">${String(index + 1).padStart(2, "0")}</span></td><td><strong>${escapeHtml(item.name)}</strong></td>`;
      const volume = `<td><strong>${formatNumber(item.total)}</strong></td>`;
      const progress = `<td><span class="progress-track"><i style="width:${item.total / max * 100}%"></i></span> <span style="color:#8691a3;font-size:8px">${forecast}</span></td>`;
      if (type === "supervisor") return `<tr>${rank}<td>${formatNumber(item.sellers.size)}</td>${volume}<td>${formatNumber(item.statuses.aceita)}</td><td>${formatNumber(item.statuses.processo)}</td><td>${formatNumber(item.statuses.pronta)}</td>${progress}</tr>`;
      const supervisor = escapeHtml(item.supervisors.values().next().value || "—");
      const completion = item.total ? `${(item.statuses.pronta / item.total * 100).toFixed(1).replace(".", ",")}%` : "—";
      return `<tr>${rank}<td>${supervisor}</td>${volume}<td>${formatNumber(item.statuses.pronta)}</td><td>${formatNumber(item.statuses.processo)}</td><td>${formatNumber(item.statuses.pendente + item.statuses.aceita)}</td><td>${completion}</td>${progress}</tr>`;
    }).join("") : `<tr><td colspan="${type === "supervisor" ? 8 : 9}"><div class="empty-state">Sem solicitações neste período.</div></td></tr>`;
  }

  function isAffirmative(value) {
    const normalized = normalize(value);
    if (!normalized || ["nao", "n", "false", "0", "naoseaplica"].includes(normalized)) return false;
    return ["sim", "s", "yes", "y", "true", "1", "possui", "ativo", "inadimplente", "churn"].includes(normalized) || Number(String(value).replace(",", ".")) > 0;
  }

  function routeCustomerStats(name) {
    const customers = filteredCustomersForAnalytics().filter((customer) => normalize(customer.Vendedor) === normalize(name));
    const stale = customers.filter((customer) => {
      const days = Number(String(customer.Dias || "").replace(",", "."));
      return !String(customer["Últ. Venda"] || "").trim() || (Number.isFinite(days) && days >= 30);
    }).length;
    return {
      clients: customers.length,
      withPos: customers.filter((customer) => isAffirmative(customer["Tem POS"])).length,
      churn: customers.filter((customer) => isAffirmative(customer["Churn?"])).length,
      delinquent: customers.filter((customer) => isAffirmative(customer["Inad ADQ"])).length,
      noMovement: stale
    };
  }

  function renderMonthlyReport() {
    const year = Number($("#monthly-report-year").value) || today.getFullYear();
    const groupKey = $("#monthly-report-group").value || "supervisor";
    const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
    const rows = new Map();
    analyticsRequests().filter((item) => new Date(item.requestedAt).getFullYear() === year).forEach((item) => {
      const name = String(item[groupKey] || "Não informado").trim() || "Não informado";
      const row = rows.get(name) || { name, supervisor: new Set(), values: Array(12).fill(0) };
      row.values[new Date(item.requestedAt).getMonth()] += Number(item.quantity || 0);
      if (item.supervisor) row.supervisor.add(item.supervisor);
      rows.set(name, row);
    });
    const sorted = [...rows.values()].map((row) => ({
      ...row,
      total: row.values.reduce((total, value) => total + value, 0),
      forecast: year === today.getFullYear() ? projection(analyticsRequests().filter((item) => item[groupKey] === row.name && monthKey(new Date(item.requestedAt)) === monthKey(today)), monthKey(today)) : null
    })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"));
    const labelMonths = months.map((key) => new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(monthDate(key)).replace(".", ""));
    const showSellerSupervisor = groupKey === "seller";
    $("#monthly-report-head").innerHTML = `<tr><th>#</th><th>${showSellerSupervisor ? "VENDEDOR / ROTA" : "SUPERVISOR"}</th>${showSellerSupervisor ? "<th>SUPERVISOR</th>" : ""}${labelMonths.map((month) => `<th>${escapeHtml(month.toUpperCase())}</th>`).join("")}<th>TOTAL ANO</th><th>PROJEÇÃO MÊS ATUAL</th></tr>`;
    const grandTotals = Array(12).fill(0);
    sorted.forEach((row) => row.values.forEach((value, index) => { grandTotals[index] += value; }));
    const currentMonthIndex = today.getMonth();
    const totalForecast = year === today.getFullYear() ? projection(analyticsRequests().filter((item) => monthKey(new Date(item.requestedAt)) === monthKey(today)), monthKey(today)) : null;
    $("#monthly-report-body").innerHTML = sorted.length ? `${sorted.map((row, index) => `<tr><td><span class="rank-medal">${String(index + 1).padStart(2, "0")}</span></td><td><strong>${escapeHtml(row.name)}</strong></td>${showSellerSupervisor ? `<td>${escapeHtml([...row.supervisor].join(", ") || "—")}</td>` : ""}${row.values.map((value, monthIndex) => `<td${monthIndex === currentMonthIndex && year === today.getFullYear() ? ' class="current-month-cell"' : ""}>${formatNumber(value)}</td>`).join("")}<td><strong>${formatNumber(row.total)}</strong></td><td>${row.forecast === null ? "—" : `<strong>${formatNumber(row.forecast)}</strong>`}</td></tr>`).join("")}<tr class="totals-row"><td></td><td><strong>TOTAL</strong></td>${showSellerSupervisor ? "<td>—</td>" : ""}${grandTotals.map((value, monthIndex) => `<td${monthIndex === currentMonthIndex && year === today.getFullYear() ? ' class="current-month-cell"' : ""}><strong>${formatNumber(value)}</strong></td>`).join("")}<td><strong>${formatNumber(grandTotals.reduce((total, value) => total + value, 0))}</strong></td><td><strong>${totalForecast === null ? "—" : formatNumber(totalForecast)}</strong></td></tr>` : `<tr><td colspan="${showSellerSupervisor ? 17 : 16}"><div class="empty-state">Ainda não há solicitações registradas em ${year}.</div></td></tr>`;
    $("#monthly-report-footer").textContent = `${formatNumber(sorted.length)} ${groupKey === "seller" ? "vendedores/rotas" : "supervisores"} · Totais baseados nas solicitações registradas no painel; os campos mensais da planilha não são contados como solicitações.`;
  }

  function renderReportYears() {
    const years = new Set([today.getFullYear(), ...state.requests.map((item) => new Date(item.requestedAt).getFullYear()).filter(Number.isFinite)]);
    const selected = $("#monthly-report-year").value || String(today.getFullYear());
    $("#monthly-report-year").innerHTML = [...years].sort((a, b) => b - a).map((year) => `<option value="${year}">${year}</option>`).join("");
    $("#monthly-report-year").value = years.has(Number(selected)) ? selected : String(today.getFullYear());
  }

  function renderCustomers() {
    const term = normalize($("#customer-search").value);
    const all = state.customers.filter((customer) => !term || normalize(Object.values(customer).join(" ")).includes(term));
    const pages = Math.max(1, Math.ceil(all.length / pageSize));
    customerPage = Math.min(customerPage, pages);
    const visible = all.slice((customerPage - 1) * pageSize, customerPage * pageSize);
    const sellers = new Set(state.customers.map((item) => item.Vendedor).filter(Boolean));
    $("#customer-count").textContent = formatNumber(state.customers.length);
    $("#customer-seller-count").textContent = formatNumber(sellers.size);
    $("#last-import-date").textContent = state.importedAt ? formatDate(state.importedAt) : "—";
    $("#customer-table-note").textContent = state.customers.length ? `${formatNumber(state.customers.length)} clientes disponíveis na base.` : "Aguardando importação de uma planilha.";
    $("#customers-table").innerHTML = visible.length ? visible.map((item) => `<tr><td><strong>${escapeHtml(item["Código"] || "—")}</strong></td><td><strong>${escapeHtml(item["Nome Fantasia"] || "—")}</strong></td><td>${escapeHtml(item.Vendedor || "—")}</td><td>${escapeHtml(item.Supervisor || "—")}</td><td>${escapeHtml([item.Cidade, item.Bairro].filter(Boolean).join(" / ") || "—")}</td><td><span class="acquirer-tag">${escapeHtml(item.Adquirente || "—")}</span></td><td>${escapeHtml(item["Próx. Visita"] || "—")}</td><td><button class="row-action" data-customer-code="${escapeHtml(item["Código"] || "")}">Detalhes</button></td></tr>`).join("") : `<tr><td colspan="8"><div class="empty-state">${state.customers.length ? "Nenhum cliente corresponde à busca." : "Importe uma planilha Excel ou CSV para começar."}</div></td></tr>`;
    $("#customer-table-footer").textContent = all.length ? `Exibindo ${formatNumber((customerPage - 1) * pageSize + 1)}–${formatNumber(Math.min(customerPage * pageSize, all.length))} de ${formatNumber(all.length)} clientes` : "0 clientes";
    $("#customer-pagination").innerHTML = pages > 1 ? `<button class="row-action" data-page="${customerPage - 1}" ${customerPage === 1 ? "disabled" : ""}>← Anterior</button><span>Página ${formatNumber(customerPage)} de ${formatNumber(pages)}</span><button class="row-action" data-page="${customerPage + 1}" ${customerPage === pages ? "disabled" : ""}>Próxima →</button>` : "";
    $("#customer-codes").innerHTML = state.customers.slice(0, 2000).map((item) => `<option value="${escapeHtml(item["Código"] || "")}">${escapeHtml(item["Nome Fantasia"] || "")}</option>`).join("");
    $("#seller-options").innerHTML = [...sellers].sort((a, b) => a.localeCompare(b, "pt-BR")).map((seller) => `<option value="${escapeHtml(seller)}"></option>`).join("");
    const supervisors = new Set(state.customers.map((item) => item.Supervisor).filter(Boolean));
    $("#supervisor-options").innerHTML = [...supervisors].sort((a, b) => a.localeCompare(b, "pt-BR")).map((supervisor) => `<option value="${escapeHtml(supervisor)}"></option>`).join("");
  }

  function refresh() {
    renderAnalyticsFilterOptions();
    renderDashboard();
    renderRequests();
    renderRanking();
    renderCustomers();
    renderReportYears();
    renderMonthlyReport();
  }

  function navigate(view) {
    if (!viewNames[view]) return;
    if (view === "usuarios" && !canManageUsers()) {
      showToast("A página de usuários está disponível somente para administradores.", true);
      return;
    }
    $$(".view").forEach((item) => item.classList.toggle("active", item.id === `view-${view}`));
    $$(".nav-link").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
    $("#breadcrumb-current").textContent = viewNames[view];
    $("#sidebar").classList.remove("open");
    $("#mobile-scrim").classList.remove("show");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (view === "usuarios") void loadAdminUsers();
  }

  async function invokeAdminFunction(payload) {
    if (!cloudClient || !cloudUser) throw new Error("Entre no painel para continuar.");
    const { action, ...details } = payload;
    const data = await apiRequest("admin-users", { userAction: action, ...details });
    if (!data || typeof data !== "object") throw new Error("A função administrativa retornou uma resposta inválida.");
    if (typeof data.error === "string") throw new Error(data.error);
    return data;
  }

  function callAdminFunction(payload) {
    if (!canManageUsers()) throw new Error("Apenas administradores ativos podem gerenciar contas.");
    return invokeAdminFunction(payload);
  }

  function scheduleAdminUsersRefresh() {
    clearTimeout(userRefreshTimer);
    userRefreshTimer = setTimeout(() => {
      if ($("#view-usuarios").classList.contains("active")) void loadAdminUsers();
    }, 350);
  }

  function renderAdminUsers() {
    const term = normalize($("#users-search").value);
    const role = $("#users-role-filter").value;
    const status = $("#users-status-filter").value;
    const filtered = adminUsers.filter((user) => {
      const matchesTerm = !term || normalize(`${user.fullName} ${user.email}`).includes(term);
      const matchesRole = !role || user.role === role;
      const matchesStatus = !status || (status === "active" ? user.active : !user.active);
      return matchesTerm && matchesRole && matchesStatus;
    });
    $("#users-total").textContent = formatNumber(adminUsers.length);
    $("#users-active").textContent = formatNumber(adminUsers.filter((user) => user.active).length);
    $("#users-admins").textContent = formatNumber(adminUsers.filter((user) => user.active && user.role === "admin").length);
    $("#users-table-note").textContent = `${formatNumber(filtered.length)} de ${formatNumber(adminUsers.length)} usuários`;
    $("#users-table").innerHTML = filtered.length ? filtered.map((user) => {
      const isCurrentUser = user.id === cloudUser?.id;
      const createdAt = user.createdAt && Number.isFinite(new Date(user.createdAt).getTime()) ? formatDate(user.createdAt) : "—";
      const lastSignIn = user.lastSignInAt && Number.isFinite(new Date(user.lastSignInAt).getTime()) ? formatDateTime(user.lastSignInAt) : "Nunca";
      return `<tr><td><div class="user-identity"><span class="user-avatar">${escapeHtml(String(user.fullName || user.email || "?").trim().charAt(0).toLocaleUpperCase("pt-BR"))}</span><div><strong>${escapeHtml(user.fullName || "Sem nome")}${isCurrentUser ? ' <span class="user-you-label">você</span>' : ""}</strong><small>${escapeHtml(user.email || "E-mail não informado")}</small></div></div></td><td><span class="user-role-tag role-${escapeHtml(user.role)}">${escapeHtml(roleNames[user.role] || user.role)}</span></td><td><span class="user-status-tag ${user.active ? "user-status-active" : "user-status-inactive"}"><i></i>${user.active ? "Ativo" : "Desativado"}</span></td><td>${escapeHtml(createdAt)}</td><td>${escapeHtml(lastSignIn)}</td><td><div class="user-actions"><button class="row-action" data-user-edit="${escapeHtml(user.id)}">Editar</button><button class="row-action user-delete-action" data-user-delete="${escapeHtml(user.id)}" ${isCurrentUser ? 'disabled title="Não é possível excluir sua própria conta."' : ""}>Excluir</button></div></td></tr>`;
    }).join("") : `<tr><td colspan="6"><div class="empty-state">${adminUsers.length ? "Nenhum usuário corresponde aos filtros." : "Não há usuários cadastrados."}</div></td></tr>`;
    $("#users-table-footer").textContent = filtered.length ? `Exibindo ${formatNumber(filtered.length)} usuário(s)` : "0 usuários";
  }

  async function loadAdminUsers() {
    if (!canManageUsers()) return;
    if (adminUsersLoading) {
      adminUsersReloadQueued = true;
      return;
    }
    adminUsersLoading = true;
    $("#users-error").hidden = true;
    $("#users-table-note").textContent = "Atualizando lista...";
    try {
      const response = await callAdminFunction({ action: "list" });
      if (!Array.isArray(response.users)) throw new Error("A lista de usuários retornada pelo servidor está inválida.");
      adminUsers = response.users;
      renderAdminUsers();
    } catch (error) {
      console.error("Não foi possível carregar a lista administrativa de usuários.", error);
      $("#users-error").textContent = `${error.message || "Não foi possível carregar os usuários."} Verifique se as Netlify Functions foram publicadas e se o banco está configurado.`;
      $("#users-error").hidden = false;
      $("#users-table-note").textContent = "A lista não pôde ser carregada.";
    } finally {
      adminUsersLoading = false;
      if (adminUsersReloadQueued) {
        adminUsersReloadQueued = false;
        void loadAdminUsers();
      }
    }
  }

  function openUserDialog(user = null) {
    if (!canManageUsers()) {
      showToast("Apenas administradores ativos podem gerenciar contas.", true);
      return;
    }
    const editing = Boolean(user);
    const isCurrentUser = user?.id === cloudUser?.id;
    $("#user-form").reset();
    $("#user-form").dataset.userId = user?.id || "";
    $("#user-form-error").textContent = "";
    $("#user-dialog-title").textContent = editing ? "Editar usuário" : "Novo usuário";
    $("#user-dialog-description").textContent = editing ? "Atualize os dados e as permissões desta conta." : "Crie um acesso para a equipe. A senha temporária deverá ser substituída no primeiro acesso.";
    $("#user-full-name").value = user?.fullName || "";
    $("#user-email").value = user?.email || "";
    $("#user-role").value = user?.role || "supervisor";
    $("#user-active").checked = user ? Boolean(user.active) : true;
    $("#user-password").value = "";
    $("#user-password").required = !editing;
    $("#user-password").disabled = isCurrentUser;
    $("#user-email").disabled = isCurrentUser;
    $("#user-role").disabled = isCurrentUser;
    $("#user-active").disabled = isCurrentUser;
    $("#user-password-hint").textContent = editing
      ? "Opcional. Informe uma nova senha temporária para exigir a troca no próximo acesso."
      : "Mínimo de 12 caracteres. Será solicitada uma nova senha no primeiro acesso.";
    $("#save-user-button").textContent = editing ? "Salvar alterações" : "Criar usuário";
    $("#user-dialog").showModal();
  }

  async function submitUserForm(event) {
    event.preventDefault();
    if (!canManageUsers()) return;
    const userId = $("#user-form").dataset.userId;
    const user = userId ? adminUsers.find((item) => item.id === userId) : null;
    const password = $("#user-password").value;
    if (!user && password.length < 12) {
      $("#user-form-error").textContent = "A senha temporária deve ter pelo menos 12 caracteres.";
      return;
    }
    const submit = $("#save-user-button");
    submit.disabled = true;
    $("#user-form-error").textContent = "";
    try {
      const payload = {
        action: user ? "update" : "create",
        ...(user ? { id: user.id } : {}),
        fullName: $("#user-full-name").value.trim(),
        email: $("#user-email").value.trim(),
        role: $("#user-role").value,
        active: $("#user-active").checked,
        ...(password ? { password } : {})
      };
      await callAdminFunction(payload);
      $("#user-form").reset();
      $("#user-form").dataset.userId = "";
      $("#user-dialog").close();
      showToast(user ? "Usuário atualizado." : "Usuário criado. A senha temporária deverá ser trocada no primeiro acesso.");
      await loadAdminUsers();
    } catch (error) {
      console.error("Não foi possível salvar a conta de usuário.", error);
      $("#user-form-error").textContent = error.message || "Não foi possível salvar o usuário.";
    } finally {
      submit.disabled = false;
    }
  }

  async function deleteAdminUser(userId) {
    const user = adminUsers.find((item) => item.id === userId);
    if (!user || user.id === cloudUser?.id) return;
    const confirmed = window.confirm(`Excluir permanentemente a conta de ${user.fullName || user.email}? A exclusão só será permitida se não houver solicitações ou histórico vinculados.`);
    if (!confirmed) return;
    try {
      await callAdminFunction({ action: "delete", id: user.id });
      showToast("Conta excluída.");
      await loadAdminUsers();
    } catch (error) {
      console.error("Não foi possível excluir a conta de usuário.", error);
      showToast(error.message || "Não foi possível excluir o usuário.", true);
    }
  }

  async function updateTemporaryPassword(event) {
    event.preventDefault();
    const password = $("#first-login-password").value;
    const confirmation = $("#first-login-password-confirm").value;
    if (password.length < 12) {
      $("#first-login-password-error").textContent = "A nova senha deve ter pelo menos 12 caracteres.";
      return;
    }
    if (password !== confirmation) {
      $("#first-login-password-error").textContent = "As senhas informadas não coincidem.";
      return;
    }
    const submit = $("#first-login-password-submit");
    submit.disabled = true;
    $("#first-login-password-error").textContent = "";
    try {
      const result = await apiRequest("change-password", { password });
      appProfile = result.profile;
      cloudUser.must_change_password = false;
      await loadCloudData();
      updateAccessUi();
      startCloudSynchronization();
      $("#first-login-password-dialog").close();
      $("#first-login-password-form").reset();
      showToast("Senha atualizada. Bem-vindo ao painel.");
    } catch (error) {
      console.error("Não foi possível concluir a troca da senha temporária.", error);
      $("#first-login-password-error").textContent = error.message || "Não foi possível atualizar a senha. Tente novamente.";
    } finally {
      submit.disabled = false;
    }
  }

  function openDialog() {
    if (cloudUser && appProfile?.role !== "supervisor") {
      showToast("Somente supervisores podem registrar solicitações.", true);
      return;
    }
    $("#request-form").reset();
    $("#form-quantity").value = "1";
    $("#customer-hint").textContent = "Digite um código para localizar o cadastro.";
    if (cloudUser) {
      $("#form-supervisor").value = appProfile.full_name;
      $("#form-supervisor").readOnly = true;
    } else {
      $("#form-supervisor").readOnly = false;
    }
    $("#request-dialog").showModal();
  }

  function findCustomer(code) {
    const key = String(code || "").trim().toLocaleLowerCase("pt-BR");
    return state.customers.find((item) => String(item["Código"] || "").trim().toLocaleLowerCase("pt-BR") === key);
  }

  function csvRows(text) {
    const firstLine = text.split(/\r?\n/, 1)[0] || "";
    const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (char === '"' && quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') quoted = !quoted;
      else if (char === delimiter && !quoted) { row.push(cell.trim()); cell = ""; }
      else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && text[index + 1] === "\n") index += 1;
        row.push(cell.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        cell = "";
      } else cell += char;
    }
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function rowsToObjects(rows) {
    if (!rows.length) throw new Error("A planilha não contém linhas para importar.");
    const requiredKeys = new Set(requiredHeaders.map(normalize));
    const headerIndex = rows.slice(0, 20).findIndex((row) => {
      const found = new Set(row.map(normalize));
      return [...requiredKeys].every((key) => found.has(key));
    });
    if (headerIndex < 0) throw new Error(`Não encontrei os cabeçalhos obrigatórios: ${requiredHeaders.join(", ")}.`);
    const headers = rows[headerIndex].map((header) => String(header ?? "").replace(/^\uFEFF/, "").trim());
    const headerLookup = new Map(headers.map((header) => [normalize(header), header]));
    const missing = requiredHeaders.filter((header) => !headerLookup.has(normalize(header)));
    if (missing.length) throw new Error(`Não encontrei as colunas obrigatórias: ${missing.join(", ")}.`);
    const canonicalNames = new Map(priorityHeaders.map((header) => [normalize(header), header]));
    const dataRows = rows.map((row, index) => ({ row, index })).slice(headerIndex + 1).filter(({ row }) => row.some((value) => String(value ?? "").trim()));
    const records = dataRows.map(({ row }) => {
      const record = {};
      headers.forEach((header, index) => { record[canonicalNames.get(normalize(header)) || header] = String(row[index] ?? "").trim(); });
      return record;
    });
    const errors = [];
    const seenCodes = new Map();
    records.forEach((record, index) => {
      const rowNumber = dataRows[index].index + 1;
      requiredHeaders.forEach((header) => {
        if (!String(record[header] || "").trim()) errors.push(`Linha ${rowNumber}: campo "${header}" vazio.`);
      });
      const code = String(record["Código"] || "").trim().toLocaleLowerCase("pt-BR");
      if (!code) return;
      if (seenCodes.has(code)) errors.push(`Linha ${rowNumber}: código duplicado "${record["Código"]}" (também na linha ${seenCodes.get(code)}).`);
      else seenCodes.set(code, rowNumber);
    });
    if (errors.length) {
      const error = new Error(`A planilha contém ${formatNumber(errors.length)} erro(s). Consulte o histórico de importações para ver as linhas.`);
      error.importDetails = errors;
      throw error;
    }
    return { records, missingOptional: priorityHeaders.filter((header) => !requiredHeaders.includes(header) && !headerLookup.has(normalize(header))) };
  }

  async function importFile(file) {
    if (!file) return;
    try {
      let rows;
      if (/\.csv$/i.test(file.name)) {
        rows = csvRows(await file.text());
      } else {
        if (!window.XLSX) throw new Error("O leitor de Excel ainda não carregou. Verifique sua conexão e tente novamente ou importe um arquivo CSV.");
        const workbook = window.XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
      }
      const imported = rowsToObjects(rows);
      const customers = imported.records;
      if (!customers.length) throw new Error("Não encontrei registros de clientes abaixo do cabeçalho.");
      const mode = $("#customer-import-mode").value;
      if (mode === "replace" && state.customers.length && !window.confirm(`A importação substituirá os ${formatNumber(state.customers.length)} clientes atuais por ${formatNumber(customers.length)} registros. Deseja continuar?`)) return;
      if (cloudUser && !["admin", "support"].includes(appProfile.role)) throw new Error("Somente administração e suporte podem importar a base compartilhada.");
      let updatedCount = 0;
      let newCount = customers.length;
      let nextCustomers = customers;
      if (mode === "merge") {
        const byCode = new Map(state.customers.map((item) => [String(item["Código"] || "").trim().toLocaleLowerCase("pt-BR"), item]));
        customers.forEach((customer) => {
          const code = String(customer["Código"] || "").trim().toLocaleLowerCase("pt-BR");
          if (byCode.has(code)) updatedCount += 1;
          byCode.set(code, { ...byCode.get(code), ...customer });
        });
        newCount = customers.length - updatedCount;
        nextCustomers = [...byCode.values()];
      }
      const previousCustomers = state.customers;
      const previousImportedAt = state.importedAt;
      state.customers = nextCustomers;
      state.importedAt = new Date().toISOString();
      if (cloudUser) {
        try {
          await saveCloudCustomers(customers, mode === "replace");
          await loadCloudData();
        } catch (error) {
          state.customers = previousCustomers;
          state.importedAt = previousImportedAt;
          throw error;
        }
      } else if (!saveState()) {
        state.customers = previousCustomers;
        state.importedAt = previousImportedAt;
        return;
      }
      customerPage = 1;
      refresh();
      const optionalNotice = imported.missingOptional.length ? ` ${formatNumber(imported.missingOptional.length)} colunas priorizadas não vieram na planilha.` : "";
      recordImportHistory({ fileName: file.name, importedAt: new Date().toISOString(), result: "Sucesso", rows: customers.length, newCount, updatedCount, mode: mode === "merge" ? "Atualizar por código" : "Substituir base" });
      showToast(mode === "merge" ? `${formatNumber(newCount)} novos e ${formatNumber(updatedCount)} atualizados.${optionalNotice}` : `${formatNumber(customers.length)} clientes importados.${optionalNotice}`);
    } catch (error) {
      console.error("Falha ao importar planilha.", error);
      recordImportHistory({ fileName: file.name, importedAt: new Date().toISOString(), result: "Falha", rows: 0, mode: $("#customer-import-mode").value === "merge" ? "Atualizar por código" : "Substituir base", message: error.message || "Falha ao importar o arquivo.", details: error.importDetails || [] });
      showToast(error.message || "Falha ao importar o arquivo.", true);
    } finally {
      $("#import-file").value = "";
    }
  }

  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function downloadCsv(filename, headers, rows) {
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadWorkbook(filename, sheets) {
    if (!window.XLSX) { showToast("Não foi possível carregar o recurso de Excel. Verifique sua conexão e tente novamente.", true); return; }
    const workbook = window.XLSX.utils.book_new();
    sheets.forEach(({ name, headers, rows }) => {
      const worksheet = window.XLSX.utils.aoa_to_sheet([headers, ...rows]);
      window.XLSX.utils.book_append_sheet(workbook, worksheet, name.slice(0, 31));
    });
    window.XLSX.writeFile(workbook, filename);
  }

  function readTable(selector) {
    return [...$$(selector)].map((row) => [...row.cells].map((cell) => cell.innerText.trim()));
  }

  function printSection(sectionId, targetId) {
    const section = $(`#${sectionId}`);
    const target = targetId ? $(`#${targetId}`) : section;
    if (!section || !target) { showToast("Relatório não encontrado para impressão.", true); return; }
    section.classList.add("print-view");
    target.classList.add("print-focus");
    document.body.classList.add("printing-report");
    const cleanup = () => {
      section.classList.remove("print-view");
      target.classList.remove("print-focus");
      document.body.classList.remove("printing-report");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
  }

  function exportCustomersXlsx() {
    if (!state.customers.length) { showToast("Importe uma base antes de exportar.", true); return; }
    const headers = [...priorityHeaders.filter((header) => state.customers.some((item) => header in item)), ...new Set(state.customers.flatMap((item) => Object.keys(item))).values()].filter((header, index, list) => list.indexOf(header) === index);
    downloadWorkbook("base-adquirencia.xlsx", [{ name: "Cadastro", headers, rows: state.customers.map((item) => headers.map((header) => item[header] || "")) }]);
  }

  function exportRequestsXlsx() {
    const headers = ["Protocolo", "Código", "Nome fantasia", "Adquirente", "Máquinas", "Vendedor", "Supervisor", "Cidade", "Bairro", "Solicitada em", "Status", "Aceita em", "Iniciada em", "Pronta em", "Recusada em", "Motivo da recusa", "Observação"];
    const rows = filteredRequests().map((item) => [formatProtocol(item), item.code, item.customer, item.acquirer, item.quantity, item.seller, item.supervisor, item.city || "", item.district || "", item.requestedAt, statusNames[item.status] || item.status, item.acceptedAt || "", item.processingAt || "", item.readyAt || "", item.rejectedAt || "", item.rejectReason || "", item.note || ""]);
    downloadWorkbook("solicitacoes-adquirencia.xlsx", [{ name: "Solicitações", headers, rows }]);
  }

  function exportMonthlyXlsx() {
    renderMonthlyReport();
    downloadWorkbook(`solicitacoes-mensais-${$("#monthly-report-year").value}.xlsx`, [{ name: "Solicitações mensais", headers: readTable("#monthly-report-head tr")[0], rows: readTable("#monthly-report-body tr") }]);
  }

  function exportManagementWorkbook() {
    const requestHeaders = ["Protocolo", "Código", "Cliente", "Adquirente", "Máquinas", "Vendedor", "Supervisor", "Cidade", "Bairro", "Solicitada em", "Status", "Aceita em", "Iniciada em", "Pronta em", "Motivo da recusa"];
    const requestRows = [...analyticsRequests()].sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt)).map((item) => [formatProtocol(item), item.code, item.customer, item.acquirer, item.quantity, item.seller, item.supervisor, item.city || "", item.district || "", item.requestedAt, statusNames[item.status] || item.status, item.acceptedAt || "", item.processingAt || "", item.readyAt || "", item.rejectReason || ""]);
    renderMonthlyReport();
    const customerHeaders = [...priorityHeaders.filter((header) => state.customers.some((item) => header in item)), ...new Set(state.customers.flatMap((item) => Object.keys(item))).values()].filter((header, index, list) => list.indexOf(header) === index);
    const customerRows = state.customers.map((item) => customerHeaders.map((header) => item[header] || ""));
    const sheets = [
      { name: "Solicitações", headers: requestHeaders, rows: requestRows },
      { name: "Ranking supervisores", headers: [...$("#supervisor-ranking-table").closest("table").tHead.rows[0].cells].map((cell) => cell.innerText.trim()), rows: readTable("#supervisor-ranking-table tr") },
      { name: "Ranking vendedores", headers: [...$("#seller-ranking-table").closest("table").tHead.rows[0].cells].map((cell) => cell.innerText.trim()), rows: readTable("#seller-ranking-table tr") },
      { name: "Solicitações mensais", headers: [...$("#monthly-report-head tr").cells].map((cell) => cell.innerText.trim()), rows: readTable("#monthly-report-body tr") },
      { name: "Evolução de rotas", headers: [...$("#route-growth-table").closest("table").tHead.rows[0].cells].map((cell) => cell.innerText.trim()), rows: readTable("#route-growth-table tr") }
    ];
    if (customerHeaders.length) sheets.push({ name: "Base de cadastro", headers: customerHeaders, rows: customerRows });
    downloadWorkbook(`relatorio-adquirencia-${$("#ranking-month").value || monthKey(today)}.xlsx`, sheets.filter((sheet) => sheet.headers.length));
  }

  function exportMonthlyReport() {
    const year = Number($("#monthly-report-year").value) || today.getFullYear();
    const groupKey = $("#monthly-report-group").value || "supervisor";
    const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
    const grouped = new Map();
    analyticsRequests().filter((item) => new Date(item.requestedAt).getFullYear() === year).forEach((item) => {
      const name = String(item[groupKey] || "Não informado").trim() || "Não informado";
      const row = grouped.get(name) || { name, supervisor: new Set(), values: Array(12).fill(0) };
      row.values[new Date(item.requestedAt).getMonth()] += Number(item.quantity || 0);
      if (item.supervisor) row.supervisor.add(item.supervisor);
      grouped.set(name, row);
    });
    const showSupervisor = groupKey === "seller";
    const headers = [groupKey === "seller" ? "Vendedor / Rota" : "Supervisor", ...(showSupervisor ? ["Supervisor(es)"] : []), ...months, "Total do ano", "Projeção mês atual"];
    const rows = [...grouped.values()].sort((a, b) => b.values.reduce((sum, value) => sum + value, 0) - a.values.reduce((sum, value) => sum + value, 0)).map((row) => {
      const total = row.values.reduce((sum, value) => sum + value, 0);
      const forecast = year === today.getFullYear() ? projection(analyticsRequests().filter((item) => item[groupKey] === row.name && monthKey(new Date(item.requestedAt)) === monthKey(today)), monthKey(today)) : "";
      return [row.name, ...(showSupervisor ? [[...row.supervisor].join(", ")] : []), ...row.values, total, forecast];
    });
    downloadCsv(`solicitacoes-${groupKey}-${year}.csv`, headers, rows);
  }

  function exportCustomers() {
    if (!state.customers.length) { showToast("Importe uma base antes de exportar.", true); return; }
    const extras = [...new Set(state.customers.flatMap((item) => Object.keys(item)))].filter((header) => !priorityHeaders.includes(header));
    const headers = [...priorityHeaders.filter((header) => state.customers.some((item) => header in item)), ...extras];
    downloadCsv("base-adquirencia.csv", headers, state.customers.map((item) => headers.map((header) => item[header] || "")));
  }

  function exportRequests() {
    const items = filteredRequests();
    const headers = ["Código", "Nome fantasia", "Adquirente", "Máquinas", "Vendedor", "Supervisor", "Solicitada em", "Status", "Aceita em", "Pronta em", "Observação"];
    const rows = items.map((item) => [item.code, item.customer, item.acquirer, item.quantity, item.seller, item.supervisor, item.requestedAt, statusNames[item.status] || item.status, item.acceptedAt || "", item.readyAt || "", item.note]);
    downloadCsv("solicitacoes-adquirencia.csv", headers, rows);
  }

  function openCustomerDetails(code) {
    const customer = findCustomer(code);
    if (!customer) return;
    $("#customer-details-title").textContent = customer["Nome Fantasia"] || `Cliente ${customer["Código"]}`;
    const orderedHeaders = [...priorityHeaders.filter((header) => header in customer), ...Object.keys(customer).filter((header) => !priorityHeaders.includes(header))];
    $("#customer-details-grid").innerHTML = orderedHeaders.map((header) => `<div class="detail-field"><span>${escapeHtml(header)}</span><strong>${escapeHtml(customer[header] || "—")}</strong></div>`).join("");
    $("#customer-details-dialog").showModal();
  }

  $$(".nav-link").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.view)));
  $$("[data-navigate]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.navigate)));
  $$("[data-open-request]").forEach((button) => button.addEventListener("click", openDialog));
  $("#menu-button").addEventListener("click", () => { $("#sidebar").classList.toggle("open"); $("#mobile-scrim").classList.toggle("show"); });
  $("#mobile-scrim").addEventListener("click", () => { $("#sidebar").classList.remove("open"); $("#mobile-scrim").classList.remove("show"); });
  $("#close-dialog").addEventListener("click", () => $("#request-dialog").close());
  $("#cancel-dialog").addEventListener("click", () => $("#request-dialog").close());
  $("#close-customer-details").addEventListener("click", () => $("#customer-details-dialog").close());
  $("#close-customer-details-footer").addEventListener("click", () => $("#customer-details-dialog").close());
  $("#close-request-history").addEventListener("click", () => $("#request-history-dialog").close());
  $("#close-request-history-footer").addEventListener("click", () => $("#request-history-dialog").close());
  $("#open-import-history").addEventListener("click", showImportHistory);
  $("#close-import-history").addEventListener("click", () => $("#import-history-dialog").close());
  $("#close-import-history-footer").addEventListener("click", () => $("#import-history-dialog").close());
  $("#request-dialog").addEventListener("click", (event) => { if (event.target === $("#request-dialog")) $("#request-dialog").close(); });
  $("#create-user-button").addEventListener("click", () => openUserDialog());
  $("#users-search").addEventListener("input", renderAdminUsers);
  $("#users-role-filter").addEventListener("change", renderAdminUsers);
  $("#users-status-filter").addEventListener("change", renderAdminUsers);
  $("#users-table").addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-user-edit]");
    if (editButton) {
      const user = adminUsers.find((item) => item.id === editButton.dataset.userEdit);
      if (user) openUserDialog(user);
      return;
    }
    const deleteButton = event.target.closest("[data-user-delete]");
    if (deleteButton && !deleteButton.disabled) void deleteAdminUser(deleteButton.dataset.userDelete);
  });
  $("#user-form").addEventListener("submit", submitUserForm);
  $("#close-user-dialog").addEventListener("click", () => $("#user-dialog").close());
  $("#cancel-user-dialog").addEventListener("click", () => $("#user-dialog").close());
  $("#first-login-password-form").addEventListener("submit", updateTemporaryPassword);
  $("#first-login-password-dialog").addEventListener("cancel", (event) => event.preventDefault());
  $("#first-login-signout").addEventListener("click", async () => {
    try {
      await apiRequest("logout");
    } catch (error) {
      console.error("Falha ao sair durante a troca obrigatória da senha.", error);
      $("#first-login-password-error").textContent = "Não foi possível encerrar a sessão. Tente novamente.";
      return;
    }
    await connectCloudSession(null);
  });
  $("#dashboard-month").value = monthKey(today);
  $("#ranking-month").value = monthKey(today);
  $("#dashboard-month").addEventListener("change", renderDashboard);
  $("#ranking-month").addEventListener("change", renderRanking);
  ["filter-start-date", "filter-end-date", "filter-supervisor", "filter-seller", "filter-city", "filter-district", "filter-acquirer", "filter-status"].forEach((id) => $(`#${id}`).addEventListener("change", refresh));
  $("#clear-analytics-filters").addEventListener("click", () => {
    ["filter-start-date", "filter-end-date", "filter-supervisor", "filter-seller", "filter-city", "filter-district", "filter-acquirer", "filter-status"].forEach((id) => { $(`#${id}`).value = ""; });
    refresh();
  });
  $("#monthly-report-year").addEventListener("change", renderMonthlyReport);
  $("#monthly-report-group").addEventListener("change", renderMonthlyReport);
  $("#export-monthly-report").addEventListener("click", exportMonthlyReport);
  $("#export-monthly-xlsx").addEventListener("click", exportMonthlyXlsx);
  $("#export-management-report").addEventListener("click", exportManagementWorkbook);
  $("#export-requests-xlsx").addEventListener("click", exportRequestsXlsx);
  $("#export-customers-xlsx").addEventListener("click", exportCustomersXlsx);
  $("#export-customers").addEventListener("click", exportCustomers);
  $("#export-requests").addEventListener("click", exportRequests);
  $("#print-management-report").addEventListener("click", () => printSection("view-ranking"));
  $("#print-monthly-report").addEventListener("click", () => printSection("view-ranking", "monthly-report-panel"));
  $("#print-route-report").addEventListener("click", () => printSection("view-ranking", "route-report-panel"));
  $("#print-requests").addEventListener("click", () => printSection("view-solicitacoes", "request-report-panel"));
  $("#print-customers").addEventListener("click", () => printSection("view-cadastros", "customer-report-panel"));
  ["request-search", "request-status-filter", "request-acquirer-filter"].forEach((id) => $(`#${id}`).addEventListener("input", renderRequests));
  $("#customer-search").addEventListener("input", () => { customerPage = 1; renderCustomers(); });
  $("#customer-pagination").addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]");
    if (!button || button.disabled) return;
    customerPage = Number(button.dataset.page);
    renderCustomers();
  });
  $("#customers-table").addEventListener("click", (event) => {
    const button = event.target.closest("[data-customer-code]");
    if (button) openCustomerDetails(button.dataset.customerCode);
  });
  $("#import-file").addEventListener("change", (event) => importFile(event.target.files[0]));
  $("#form-code").addEventListener("input", (event) => {
    const customer = findCustomer(event.target.value);
    if (!customer) {
      $("#form-customer").value = "";
      $("#form-seller").value = "";
      $("#form-acquirer").value = "";
      if (!cloudUser) $("#form-supervisor").value = "";
      $("#customer-hint").textContent = "Código não localizado. Você pode preencher os dados manualmente.";
      return;
    }
    $("#form-customer").value = customer["Nome Fantasia"] || "";
    $("#form-seller").value = customer.Vendedor || "";
    $("#form-supervisor").value = customer.Supervisor || "";
    if (["Stone", "RV Pay", "Equis", "Pague Banck"].includes(customer.Adquirente)) $("#form-acquirer").value = customer.Adquirente;
    $("#customer-hint").textContent = `Cadastro localizado · ${[customer.Cidade, customer.Bairro].filter(Boolean).join(" / ") || "sem localização informada"}`;
  });
  $("#request-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") || "").trim();
    const matchingCustomer = findCustomer(code);
    if (cloudUser && !matchingCustomer) {
      showToast("O código não foi encontrado na base compartilhada de clientes.", true);
      return;
    }
    if (!cloudUser && state.customers.length && !matchingCustomer) {
      showToast("O código precisa existir na base importada antes de abrir uma solicitação.", true);
      return;
    }
    const duplicate = state.requests.some((item) => item.code === code && item.acquirer === String(data.get("acquirer")) && ["pendente", "aceita", "processo"].includes(item.status));
    if (duplicate) {
      showToast("Já existe uma solicitação em aberto para este cliente e adquirente.", true);
      return;
    }
    const requestedAt = new Date().toISOString();
    const request = {
      id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      protocol: cloudUser ? null : Math.max(0, ...state.requests.map((item) => Number(item.protocol) || 0)) + 1,
      requestedAt,
      status: "pendente",
      code,
      customer: String(data.get("customer") || matchingCustomer?.["Nome Fantasia"] || "").trim() || "Cliente sem nome",
      city: matchingCustomer?.Cidade || "",
      district: matchingCustomer?.Bairro || "",
      acquirer: String(data.get("acquirer")),
      quantity: Math.max(1, Number(data.get("quantity")) || 1),
      seller: String(data.get("seller") || "").trim(),
      supervisor: cloudUser ? appProfile.full_name : String(data.get("supervisor") || "").trim(),
      note: String(data.get("note") || "").trim(),
      history: [{ fromStatus: null, toStatus: "pendente", actor: cloudUser ? appProfile.full_name : String(data.get("supervisor") || "").trim(), at: requestedAt }]
    };
    state.requests.push(request);
    if (cloudUser) {
      try {
        await insertCloudRequest(request);
      } catch (error) {
        state.requests.pop();
        console.error("Não foi possível registrar a solicitação na base compartilhada.", error);
        showToast(error.message || "Falha ao registrar a solicitação compartilhada.", true);
        return;
      }
    } else if (!saveState()) {
      state.requests.pop();
      return;
    }
    $("#request-dialog").close();
    refresh();
    showToast("Solicitação registrada e adicionada ao fim da fila.");
  });
  $("#requests-table").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const request = state.requests.find((item) => item.id === button.dataset.id);
    if (!request) return;
    if (button.dataset.action === "history") {
      const history = request.history || [];
      $("#request-history-title").textContent = request.customer || "Histórico da solicitação";
      $("#request-history-protocol").textContent = `${formatProtocol(request)} · ${request.code}`;
      $("#request-history-list").innerHTML = history.length ? history.map((entry) => `<div class="history-entry"><span class="history-marker"></span><div><strong>${escapeHtml(entry.toStatus ? statusNames[entry.toStatus] || entry.toStatus : "Solicitada")}</strong><small>${escapeHtml(entry.actor || "Sistema")} · ${formatDateTime(entry.at)}</small>${entry.reason ? `<p>${escapeHtml(entry.reason)}</p>` : ""}</div></div>`).join("") : '<div class="empty-state">Nenhuma movimentação registrada.</div>';
      $("#request-history-dialog").showModal();
      return;
    }
    if (cloudUser && !["support", "admin"].includes(appProfile?.role)) {
      showToast("Somente suporte e administração podem atualizar solicitações.", true);
      return;
    }
    const nextStatus = { accept: "aceita", start: "processo", ready: "pronta", reject: "recusada" }[button.dataset.action];
    if (!nextStatus) return;
    if (button.dataset.action === "accept") {
      const firstPending = [...state.requests].filter((item) => item.status === "pendente").sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt))[0];
      if (firstPending?.id !== request.id) {
        showToast("A fila deve ser atendida da solicitação mais antiga para a mais recente.", true);
        return;
      }
    }
    if (button.dataset.action === "start" && request.status !== "aceita") return;
    if (button.dataset.action === "ready" && request.status !== "processo") return;
    if (button.dataset.action === "reject" && !["pendente", "aceita", "processo"].includes(request.status)) return;
    const reason = button.dataset.action === "reject" ? window.prompt("Informe o motivo da recusa:")?.trim() : "";
    if (button.dataset.action === "reject" && !reason) {
      showToast("A recusa exige um motivo.", true);
      return;
    }
    const previous = { status: request.status, acceptedAt: request.acceptedAt, processingAt: request.processingAt, readyAt: request.readyAt, rejectedAt: request.rejectedAt, rejectReason: request.rejectReason, history: request.history };
    const changedAt = new Date().toISOString();
    request.status = nextStatus;
    if (nextStatus === "aceita") request.acceptedAt = changedAt;
    if (nextStatus === "processo") request.processingAt = changedAt;
    if (nextStatus === "pronta") request.readyAt = changedAt;
    if (nextStatus === "recusada") {
      request.rejectedAt = changedAt;
      request.rejectReason = reason;
    }
    if (cloudUser) {
      try {
        await changeCloudRequestStatus(request, nextStatus, reason);
      } catch (error) {
        Object.assign(request, previous);
        console.error("Não foi possível avançar a solicitação compartilhada.", error);
        showToast(error.message || "A solicitação não foi atualizada.", true);
        return;
      }
    }
    request.history = [...(request.history || []), { fromStatus: previous.status, toStatus: nextStatus, actor: cloudUser ? appProfile.full_name : "Suporte", reason, at: changedAt }];
    if (!cloudUser) {
      if (!saveState()) {
        Object.assign(request, previous);
        return;
      }
    }
    refresh();
    showToast({ aceita: "Solicitação aceita pelo suporte.", processo: "Processamento iniciado.", pronta: "Solicitação marcada como pronta.", recusada: "Solicitação recusada com motivo registrado." }[nextStatus]);
  });
  window.addEventListener("storage", (event) => {
    if (cloudUser || event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const updated = JSON.parse(event.newValue);
      if (!Array.isArray(updated.requests) || !Array.isArray(updated.customers)) throw new Error("Os dados atualizados estão em formato inválido.");
      state = updated;
      refresh();
      showToast("Os dados foram atualizados em outra aba deste navegador.");
    } catch (error) {
      console.error("Não foi possível sincronizar os dados de outra aba.", error);
      showToast("Não foi possível sincronizar os dados de outra aba.", true);
    }
  });
  $("#auth-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!cloudClient) {
      $("#auth-error").textContent = "O acesso compartilhado não está disponível. Confirme se o site está publicado no Netlify.";
      return;
    }
    const submit = $("#auth-form button[type=submit]");
    submit.disabled = true;
    $("#auth-error").textContent = "";
    try {
      const result = await apiRequest("login", {
        email: $("#auth-email").value.trim(),
        password: $("#auth-password").value
      });
      if (!result.profile) throw new Error("A API não retornou o perfil autenticado.");
      await connectCloudSession({
        user: {
          id: result.profile.id,
          email: result.profile.email,
          must_change_password: result.profile.must_change_password
        },
        profile: result.profile
      });
    } catch (error) {
      console.error("Falha na autenticação.", error);
      $("#auth-error").textContent = error.message || "Não foi possível entrar. Verifique e-mail e senha ou fale com a administração.";
    } finally {
      submit.disabled = false;
    }
  });
  $("#use-local-mode").addEventListener("click", () => {
    $("#auth-dialog").close();
    $("#auth-error").textContent = "";
    showToast("Modo local ativo neste navegador.");
  });
  $("#auth-action").addEventListener("click", async () => {
    if (cloudUser) {
      try {
        await apiRequest("logout");
      } catch (error) {
        console.error("Falha ao sair da sessão.", error);
        showToast("Não foi possível encerrar a sessão.", true);
        return;
      }
      await connectCloudSession(null);
      return;
    }
    $("#auth-dialog").showModal();
  });
  refresh();
  updateAccessUi();
  initializeCloud();
})();
