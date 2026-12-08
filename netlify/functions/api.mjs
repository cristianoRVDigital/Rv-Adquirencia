import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  isValidPassword,
  isValidRole,
  loginAttemptKey,
  normalizeEmail,
  readSessionCookie,
  sessionCookie,
  verifyPassword
} from "./lib/security.mjs";

const sessionLifetimeSeconds = 60 * 60 * 24 * 7;
const maxRequestBytes = 4 * 1024 * 1024;
const dataPageSize = 75;
const maxImportBatchSize = 100;
const acquirers = ["Stone", "RV Pay", "Equis", "Pague Banck"];
const statuses = ["aceita", "processo", "pronta", "recusada"];
const rolesAllowedToImport = ["admin", "support"];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const dummyPasswordHash = hashPassword("Invalid-account placeholder password");

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

function errorResponse(message, status = 400, headers = {}) {
  return jsonResponse({ error: message }, status, headers);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value, maxLength = 500) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function publicProfile(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    role: row.role,
    active: row.active,
    must_change_password: row.must_change_password,
    email: row.email,
    created_at: row.created_at,
    last_sign_in_at: row.last_sign_in_at
  };
}

function toUser(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    active: row.active,
    createdAt: row.created_at,
    lastSignInAt: row.last_sign_in_at
  };
}

function isSecureRequest(request) {
  return new URL(request.url).protocol === "https:";
}

function originIsAllowed(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > maxRequestBytes) throw Object.assign(new Error("O conteúdo excede o limite permitido."), { status: 413 });
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maxRequestBytes) throw Object.assign(new Error("O conteúdo excede o limite permitido."), { status: 413 });
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("O corpo da solicitação deve ser um JSON válido."), { status: 400 });
  }
}

function database() {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error("O banco de dados não está configurado."), { status: 503 });
  return neon(process.env.DATABASE_URL);
}

async function currentSession(sql, request) {
  const token = readSessionCookie(request.headers.get("cookie") || "");
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const rows = await sql`
    select p.id, p.email, p.full_name, p.role, p.active, p.must_change_password,
           p.created_at, p.last_sign_in_at
    from sessions s
    join profiles p on p.id = s.user_id
    where s.token_hash = ${tokenHash}
      and s.expires_at > now()
      and p.active = true
    limit 1
  `;
  if (!rows[0]) {
    await sql`delete from sessions where token_hash = ${tokenHash}`;
    return null;
  }
  return publicProfile(rows[0]);
}

async function requireSession(sql, request) {
  const profile = await currentSession(sql, request);
  if (!profile) throw Object.assign(new Error("Sua sessão expirou. Entre novamente para continuar."), { status: 401 });
  return profile;
}

function requireRole(profile, allowedRoles) {
  if (!allowedRoles.includes(profile.role)) throw Object.assign(new Error("Seu perfil não tem permissão para esta operação."), { status: 403 });
}

async function login(sql, request, input) {
  const email = normalizeEmail(input.email);
  const password = input.password;
  if (!isValidEmail(email) || typeof password !== "string" || password.length > 128) {
    return errorResponse("Não foi possível entrar. Verifique e-mail e senha ou fale com a administração.", 401);
  }
  const forwardedIp = request.headers.get("x-nf-client-connection-ip") || "unknown";
  const attemptKey = loginAttemptKey(email, forwardedIp);
  const blocked = await sql`select blocked_until from auth_login_attempts where attempt_key = ${attemptKey} and blocked_until > now() limit 1`;
  if (blocked.length) return errorResponse("Muitas tentativas de acesso. Aguarde 15 minutos e tente novamente.", 429);

  const rows = await sql`
    select id, email, full_name, role, active, password_hash, must_change_password,
           created_at, last_sign_in_at
    from profiles where email = ${email} limit 1
  `;
  const profile = rows[0];
  const passwordMatches = await verifyPassword(password, profile ? profile.password_hash : await dummyPasswordHash);
  if (!profile || !profile.active || !passwordMatches) {
    await sql`
      insert into auth_login_attempts (attempt_key, failures, window_started_at)
      values (${attemptKey}, 1, now())
      on conflict (attempt_key) do update set
        failures = case
          when auth_login_attempts.window_started_at < now() - interval '15 minutes' then 1
          else auth_login_attempts.failures + 1
        end,
        window_started_at = case
          when auth_login_attempts.window_started_at < now() - interval '15 minutes' then now()
          else auth_login_attempts.window_started_at
        end,
        blocked_until = case
          when auth_login_attempts.window_started_at < now() - interval '15 minutes' then null
          when auth_login_attempts.failures + 1 >= 5 then now() + interval '15 minutes'
          else auth_login_attempts.blocked_until
        end
    `;
    return errorResponse("Não foi possível entrar. Verifique e-mail e senha ou fale com a administração.", 401);
  }

  await sql`delete from auth_login_attempts where attempt_key = ${attemptKey}`;
  await sql`delete from sessions where expires_at <= now()`;
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);
  await sql`
    insert into sessions (token_hash, user_id, expires_at)
    values (${tokenHash}, ${profile.id}, now() + interval '7 days')
  `;
  const updatedRows = await sql`
    update profiles set last_sign_in_at = now(), updated_at = now()
    where id = ${profile.id}
    returning id, email, full_name, role, active, must_change_password, created_at, last_sign_in_at
  `;
  return jsonResponse(
    { profile: publicProfile(updatedRows[0]) },
    200,
    { "set-cookie": sessionCookie(token, isSecureRequest(request), sessionLifetimeSeconds) }
  );
}

async function loadDataPage(sql, profile, input) {
  const collection = input.collection;
  const offset = Number(input.offset || 0);
  if (!["requests", "history", "customers"].includes(collection) || !Number.isSafeInteger(offset) || offset < 0 || offset > 10_000_000) {
    return errorResponse("A coleção ou posição de leitura é inválida.");
  }
  let rows;
  let importedAt = null;
  if (collection === "requests") {
    rows = profile.role === "supervisor"
      ? await sql`select * from requests where supervisor_id = ${profile.id} order by requested_at, id limit ${dataPageSize + 1} offset ${offset}`
      : await sql`select * from requests order by requested_at, id limit ${dataPageSize + 1} offset ${offset}`;
  } else if (collection === "history") {
    rows = profile.role === "supervisor"
      ? await sql`
        select h.* from request_status_history h
        join requests r on r.id = h.request_id
        where r.supervisor_id = ${profile.id}
        order by h.changed_at, h.id limit ${dataPageSize + 1} offset ${offset}
      `
      : await sql`select * from request_status_history order by changed_at, id limit ${dataPageSize + 1} offset ${offset}`;
  } else {
    const isStaff = rolesAllowedToImport.includes(profile.role);
    rows = isStaff
      ? await sql`select * from customers order by name, code limit ${dataPageSize + 1} offset ${offset}`
      : await sql`
        select code, name, seller, supervisor, city, district, acquirer, next_visit, '{}'::jsonb as data, updated_at
        from customers order by name, code limit ${dataPageSize + 1} offset ${offset}
      `;
    if (offset === 0) {
      const latestRows = await sql`select max(updated_at) as updated_at from customers`;
      importedAt = latestRows[0]?.updated_at || null;
    }
  }
  const hasMore = rows.length > dataPageSize;
  return jsonResponse({
    rows: rows.slice(0, dataPageSize),
    nextOffset: hasMore ? offset + dataPageSize : null,
    importedAt
  });
}

async function listUsers(sql) {
  const rows = await sql`
    select id, full_name, email, role, active, created_at, last_sign_in_at
    from profiles order by full_name, email
  `;
  return jsonResponse({ users: rows.map(toUser) });
}

async function adminUsers(sql, profile, input) {
  requireRole(profile, ["admin"]);
  const action = input.userAction;
  if (action === "list") return listUsers(sql);

  if (action === "create") {
    const fullName = cleanText(input.fullName, 120);
    const email = normalizeEmail(input.email);
    if (!fullName) return errorResponse("Informe um nome com até 120 caracteres.");
    if (!isValidEmail(email)) return errorResponse("Informe um e-mail válido.");
    if (!isValidRole(input.role)) return errorResponse("Selecione um perfil válido.");
    if (typeof input.active !== "boolean") return errorResponse("Informe se a conta está ativa.");
    if (!isValidPassword(input.password)) return errorResponse("A senha temporária deve ter entre 12 e 128 caracteres.");
    const passwordHash = await hashPassword(input.password);
    const rows = await sql`
      insert into profiles (email, full_name, role, active, password_hash, must_change_password)
      values (${email}, ${fullName}, ${input.role}, ${input.active}, ${passwordHash}, true)
      returning id, email, full_name, role, active, created_at, last_sign_in_at
    `;
    return jsonResponse({ user: toUser(rows[0]) }, 201);
  }

  if (action === "update") {
    const id = cleanText(input.id, 80);
    const fullName = cleanText(input.fullName, 120);
    const email = normalizeEmail(input.email);
    if (!uuidPattern.test(id)) return errorResponse("Identificador de usuário inválido.");
    if (!fullName) return errorResponse("Informe um nome com até 120 caracteres.");
    if (!isValidEmail(email)) return errorResponse("Informe um e-mail válido.");
    if (!isValidRole(input.role)) return errorResponse("Selecione um perfil válido.");
    if (typeof input.active !== "boolean") return errorResponse("Informe se a conta está ativa.");
    if (input.password !== undefined && !isValidPassword(input.password)) return errorResponse("A nova senha temporária deve ter entre 12 e 128 caracteres.");

    const passwordHash = input.password === undefined ? null : await hashPassword(input.password);
    const rows = await sql`
      select * from update_user_profile(
        ${profile.id}::uuid, ${id}::uuid, ${email}, ${fullName}, ${input.role}, ${input.active}, ${passwordHash}
      )
    `;
    return jsonResponse({ user: toUser(rows[0]) });
  }

  if (action === "delete") {
    const id = cleanText(input.id, 80);
    if (!uuidPattern.test(id)) return errorResponse("Identificador de usuário inválido.");
    await sql`select delete_user_profile(${profile.id}::uuid, ${id}::uuid)`;
    return jsonResponse({ success: true, id });
  }

  return errorResponse("Ação administrativa não reconhecida.");
}

async function importCustomers(sql, profile, input) {
  requireRole(profile, rolesAllowedToImport);
  if (input.action === "import-start") {
    if (!["merge", "replace"].includes(input.mode)) return errorResponse("Selecione um modo de importação válido.");
    await sql`delete from customer_imports where expires_at <= now()`;
    const rows = await sql`
      insert into customer_imports (owner_id, mode)
      values (${profile.id}, ${input.mode})
      returning id
    `;
    return jsonResponse({ importId: rows[0].id }, 201);
  }
  if (input.action === "import-batch") {
    if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > maxImportBatchSize) {
      return errorResponse(`Envie de 1 a ${maxImportBatchSize} registros por lote.`);
    }
    const importId = cleanText(input.importId, 80);
    if (!uuidPattern.test(importId)) return errorResponse("Identificador de importação inválido.");
    const rows = input.rows.map((row) => {
      if (!isRecord(row) || !isRecord(row.data)) throw Object.assign(new Error("Formato de cadastro inválido."), { status: 400 });
      const code = cleanText(row.code, 200);
      if (!code) throw Object.assign(new Error("Todos os registros devem ter código."), { status: 400 });
      const payload = {
        code,
        name: cleanText(row.name, 500),
        seller: cleanText(row.seller, 500),
        supervisor: cleanText(row.supervisor, 500),
        city: cleanText(row.city, 500),
        district: cleanText(row.district, 500),
        acquirer: cleanText(row.acquirer, 100),
        next_visit: cleanText(row.next_visit, 100),
        data: row.data
      };
      if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 32_000) {
        throw Object.assign(new Error(`O registro ${code} excede o tamanho permitido.`), { status: 413 });
      }
      return { code, payload };
    });
    const importRows = await sql`
      select id from customer_imports
      where id = ${importId} and owner_id = ${profile.id} and expires_at > now()
      limit 1
    `;
    if (!importRows.length) return errorResponse("A sessão de importação expirou ou não pertence a este usuário.", 404);
    const encodedRows = JSON.stringify(rows);
    await sql`
      insert into customer_import_rows (import_id, code, payload)
      select ${importId}::uuid, item.code, item.payload
      from jsonb_to_recordset(${encodedRows}::jsonb) as item(code text, payload jsonb)
    `;
    return jsonResponse({ received: rows.length });
  }
  if (input.action === "import-complete") {
    const importId = cleanText(input.importId, 80);
    if (!uuidPattern.test(importId)) return errorResponse("Identificador de importação inválido.");
    const result = await sql`select finalize_customer_import(${importId}::uuid, ${profile.id}) as imported_count`;
    return jsonResponse({ imported: Number(result[0].imported_count) });
  }
  if (input.action === "import-abort") {
    const importId = cleanText(input.importId, 80);
    if (!uuidPattern.test(importId)) return errorResponse("Identificador de importação inválido.");
    await sql`delete from customer_imports where id = ${importId}::uuid and owner_id = ${profile.id}`;
    return jsonResponse({ success: true });
  }
  return errorResponse("Ação de importação não reconhecida.", 404);
}

async function handleAction(sql, request, input) {
  if (!isRecord(input) || typeof input.action !== "string") return errorResponse("Informe uma ação válida.");

  if (input.action === "login") return login(sql, request, input);
  if (input.action === "logout") {
    const token = readSessionCookie(request.headers.get("cookie") || "");
    if (token) await sql`delete from sessions where token_hash = ${hashSessionToken(token)}`;
    return jsonResponse({ success: true }, 200, { "set-cookie": clearSessionCookie(isSecureRequest(request)) });
  }
  if (input.action === "session") {
    const profile = await currentSession(sql, request);
    const cookie = readSessionCookie(request.headers.get("cookie") || "");
    return jsonResponse({ profile }, 200, !profile && cookie ? { "set-cookie": clearSessionCookie(isSecureRequest(request)) } : {});
  }

  const profile = await requireSession(sql, request);
  if (input.action === "load-data") return loadDataPage(sql, profile, input);
  if (input.action === "change-password") {
    if (!profile.must_change_password) return errorResponse("A troca de senha temporária não está pendente.", 409);
    if (!isValidPassword(input.password)) return errorResponse("A nova senha deve ter entre 12 e 128 caracteres.");
    const passwordHash = await hashPassword(input.password);
    const rows = await sql`
      update profiles set password_hash = ${passwordHash}, must_change_password = false, updated_at = now()
      where id = ${profile.id} and active = true
      returning id, email, full_name, role, active, must_change_password, created_at, last_sign_in_at
    `;
    if (!rows[0]) return errorResponse("A conta não está mais ativa.", 403);
    return jsonResponse({ profile: publicProfile(rows[0]) });
  }
  if (input.action === "create-request") {
    const code = cleanText(input.code, 200);
    const customer = cleanText(input.customer, 500);
    const acquirer = cleanText(input.acquirer, 100);
    const quantity = Number(input.quantity);
    if (!code || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100_000 || !acquirers.includes(acquirer)) {
      return errorResponse("Confira o código, a quantidade e a adquirente da solicitação.");
    }
    const rows = await sql`
      select * from create_request(
        ${randomUUID()}::uuid, ${profile.id}::uuid, ${code}, ${customer},
        ${acquirer}, ${quantity}, ${cleanText(input.seller, 500)}, ${cleanText(input.note, 2000)}
      )
    `;
    return jsonResponse({ request: rows[0] }, 201);
  }
  if (input.action === "change-request-status") {
    requireRole(profile, ["support", "admin"]);
    const id = cleanText(input.id, 80);
    if (!uuidPattern.test(id) || !statuses.includes(input.status)) return errorResponse("Identificador ou status inválido.");
    const rows = await sql`
      select * from transition_request(
        ${id}::uuid, ${profile.id}::uuid, ${input.status}, ${cleanText(input.reason, 2000) || null}
      )
    `;
    return jsonResponse({ request: rows[0] });
  }
  if (input.action.startsWith("import-")) return importCustomers(sql, profile, input);
  if (input.action === "admin-users") return adminUsers(sql, profile, input);
  return errorResponse("Ação não reconhecida.", 404);
}

export default async function handler(request) {
  const secure = isSecureRequest(request);
  if (request.method !== "POST") return errorResponse("Método não permitido.", 405, { allow: "POST" });
  if (!originIsAllowed(request)) return errorResponse("Origem não autorizada.", 403);

  try {
    const input = await readJsonBody(request);
    const sql = database();
    return await handleAction(sql, request, input);
  } catch (error) {
    const businessErrorStatuses = new Map([
      ["Somente supervisores ativos podem registrar solicitações.", 403],
      ["Quantidade ou adquirente inválida.", 400],
      ["O código do cliente não foi encontrado na base compartilhada.", 404],
      ["Já existe uma solicitação em aberto para este cliente e adquirente.", 409],
      ["Somente suporte e administração ativos podem atualizar solicitações.", 403],
      ["Solicitação não encontrada.", 404],
      ["Transição de status inválida.", 409],
      ["A recusa exige um motivo.", 400],
      ["A fila deve ser atendida da solicitação mais antiga para a mais recente.", 409],
      ["Somente administração e suporte ativos podem importar a base.", 403],
      ["A sessão de importação expirou ou não pertence a este usuário.", 404],
      ["A importação não contém registros.", 400],
      ["Já existe uma conta administradora.", 409],
      ["Apenas administradores ativos podem gerenciar contas.", 403],
      ["Usuário não encontrado.", 404],
      ["O último administrador ativo não pode ser desativado ou rebaixado.", 409],
      ["O último administrador ativo não pode ser excluído.", 409],
      ["Você não pode excluir sua própria conta.", 409],
      ["Por segurança, sua própria conta não pode alterar e-mail, perfil, situação ou senha temporária nesta tela.", 409]
    ]);
    const status = Number.isInteger(error?.status)
      ? error.status
      : error?.code === "23505" ? 409
        : businessErrorStatuses.get(error?.message) || (error?.message?.startsWith("A conta possui ") ? 409 : 500);
    if (status >= 500) console.error("Erro ao processar a API de adquirência.", error);
    const duplicateMessage = error?.constraint === "profiles_email_key"
      ? "Este e-mail já está cadastrado."
      : error?.constraint === "requests_no_open_duplicate"
        ? "Já existe uma solicitação em aberto para este cliente e adquirente."
        : "O registro informado já existe.";
    return jsonResponse(
      { error: status >= 500 ? "Não foi possível concluir a operação. Tente novamente ou fale com a administração." : error?.code === "23505" ? duplicateMessage : error.message },
      status,
      error?.clearSession ? { "set-cookie": clearSessionCookie(secure) } : {}
    );
  }
}
