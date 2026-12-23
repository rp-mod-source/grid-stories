import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVER_KEY = Deno.env.get("GRID_STORIES_SERVICE_KEY") || "";
const CODE_PEPPER = Deno.env.get("GRID_STORIES_CODE_PEPPER") || "";
const CODE_ITERATIONS = 210_000;
const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 6_000_000;
const ALLOWED_ORIGINS = new Set([
  "https://rp-mod-source.github.io",
  "http://localhost:4182",
  "http://127.0.0.1:4182"
]);
const encoder = new TextEncoder();
const supabase: SupabaseClient | null = SUPABASE_URL && SERVER_KEY
  ? createClient(SUPABASE_URL, SERVER_KEY, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

type Account = { id: string };
type CareerRow = {
  id: string;
  mode: "solo" | "coop";
  owner_id: string;
  member_ids: string[];
  code: string | null;
  version: number;
  data: Record<string, unknown>;
  updated_at: string;
};

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly data?: unknown) {
    super(message);
  }
}

function jsonResponse(body: unknown, status: number, origin: string | null) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", vary: "Origin" });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "POST, OPTIONS");
    headers.set("access-control-allow-headers", "authorization, apikey, content-type");
    headers.set("access-control-max-age", "86400");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const fromHex = (value: string) => new Uint8Array(value.match(/.{2}/g)?.map(byte => parseInt(byte, 16)) || []);
const randomHex = (size: number) => hex(crypto.getRandomValues(new Uint8Array(size)));
const normalizeCode = (value: unknown) => typeof value === "string" ? value.normalize("NFKC").trim().toLowerCase() : "";

async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

async function hashCode(code: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    hash: "SHA-256",
    salt: fromHex(salt),
    iterations: CODE_ITERATIONS
  }, key, 256);
  return hex(new Uint8Array(bits));
}

function sameHash(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

function readCode(value: unknown) {
  const code = normalizeCode(value);
  if (code.length < 12 || code.length > 128) {
    throw new HttpError(400, "Le code secret doit contenir entre 12 et 128 caractères.");
  }
  return code;
}

function requireSupabase() {
  if (!supabase || !CODE_PEPPER) {
    throw new HttpError(503, "Le serveur de comptes n'est pas encore configuré.");
  }
  return supabase;
}

async function allowAttempt(request: Request, admin: SupabaseClient) {
  const source = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("cf-connecting-ip")
    || "unknown";
  const sourceHash = await hmac(source, SERVER_KEY);
  const { data, error } = await admin.rpc("consume_code_login_attempt", { source_hash: sourceHash });
  if (error) throw new HttpError(503, "Le contrôle de tentatives de connexion est indisponible.");
  if (data !== true) throw new HttpError(429, "Trop de tentatives. Réessaie dans quelques minutes.");
}

async function createSession(admin: SupabaseClient, accountId: string) {
  const sessionToken = randomHex(32);
  const { error } = await admin.from("code_sessions").insert({
    token_hash: await sha256(sessionToken),
    account_id: accountId,
    expires_at: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  });
  if (error) throw new HttpError(503, "Impossible de créer la session.");
  return sessionToken;
}

async function accountForToken(admin: SupabaseClient, token: string): Promise<Account> {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new HttpError(401, "Session invalide.");
  const { data, error } = await admin.from("code_sessions")
    .select("account_id")
    .eq("token_hash", await sha256(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new HttpError(503, "Impossible de vérifier la session.");
  if (!data) throw new HttpError(401, "Session expirée. Reconnecte-toi avec ton code.");
  return { id: data.account_id };
}

async function signUp(request: Request, body: Record<string, unknown>, admin: SupabaseClient) {
  await allowAttempt(request, admin);
  const code = readCode(body.code);
  const codeLookupHash = await hmac(code, CODE_PEPPER);
  const { data: existing, error: lookupError } = await admin.from("code_accounts")
    .select("id").eq("code_lookup_hash", codeLookupHash).maybeSingle();
  if (lookupError) throw new HttpError(503, "Impossible de vérifier la disponibilité du code.");
  if (existing) throw new HttpError(409, "Ce code est déjà utilisé. Choisis-en un autre.");

  const email = `${crypto.randomUUID()}@accounts.grid-stories.invalid`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: randomHex(32),
    email_confirm: true,
    user_metadata: { authentication: "personal-code" }
  });
  if (createError || !created.user) throw new HttpError(503, "Impossible de créer le compte.");

  const salt = randomHex(16);
  const { error: accountError } = await admin.from("code_accounts").insert({
    id: created.user.id,
    code_lookup_hash: codeLookupHash,
    code_salt: salt,
    code_hash: await hashCode(code, salt)
  });
  if (accountError) {
    await admin.auth.admin.deleteUser(created.user.id);
    if (accountError.code === "23505") throw new HttpError(409, "Ce code est déjà utilisé. Choisis-en un autre.");
    throw new HttpError(503, "Impossible d'enregistrer le compte.");
  }

  try {
    return { accountId: created.user.id, sessionToken: await createSession(admin, created.user.id) };
  } catch (error) {
    await admin.from("code_accounts").delete().eq("id", created.user.id);
    await admin.auth.admin.deleteUser(created.user.id);
    throw error;
  }
}

async function signIn(request: Request, body: Record<string, unknown>, admin: SupabaseClient) {
  await allowAttempt(request, admin);
  const code = readCode(body.code);
  const codeLookupHash = await hmac(code, CODE_PEPPER);
  const { data: account, error } = await admin.from("code_accounts")
    .select("id, code_salt, code_hash")
    .eq("code_lookup_hash", codeLookupHash)
    .maybeSingle();
  if (error) throw new HttpError(503, "Impossible de vérifier le code.");
  if (!account || !sameHash(await hashCode(code, account.code_salt), account.code_hash)) {
    throw new HttpError(401, "Code incorrect.");
  }
  return { accountId: account.id, sessionToken: await createSession(admin, account.id) };
}

function careerFromRow(row: CareerRow) {
  return {
    ...row.data,
    id: row.id,
    ownerId: row.owner_id,
    memberIds: row.member_ids,
    code: row.code,
    version: row.version,
    savedAtIso: row.updated_at
  };
}

function careerData(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "Carrière invalide.");
  }
  const career = value as Record<string, unknown>;
  if (typeof career.id !== "string" || !/^gs_[a-z0-9_]{6,60}$/.test(career.id)
    || !Array.isArray(career.drivers) || !Array.isArray(career.calendar)) {
    throw new HttpError(400, "Carrière incomplète.");
  }
  const { id, ownerId, memberIds, code, version, savedAtIso, _dirty, ...data } = career;
  return { id, version: Number.isInteger(version) ? version as number : 0, data };
}

function newRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return "GS-" + Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
}

async function handleCareer(body: Record<string, unknown>, account: Account, admin: SupabaseClient) {
  const action = body.action;
  if (action === "list") {
    if (body.mode !== "solo" && body.mode !== "coop") throw new HttpError(400, "Mode de carrière invalide.");
    const { data, error } = await admin.from("careers").select("*")
      .eq("mode", body.mode).contains("member_ids", [account.id]).order("updated_at", { ascending: false });
    if (error) throw new HttpError(503, "Impossible de charger les carrières.");
    return { items: data.map(careerFromRow) };
  }

  if (action === "get") {
    const { data, error } = await admin.from("careers").select("*").eq("id", body.id).maybeSingle();
    if (error) throw new HttpError(503, "Impossible de charger cette carrière.");
    if (!data || !data.member_ids.includes(account.id)) throw new HttpError(404, "Carrière introuvable.");
    const career = careerFromRow(data);
    return career.version === body.version ? { unchanged: true } : { career };
  }

  if (action === "save") {
    const { id, version, data } = careerData(body.career);
    if (version > 0) {
      const { data: current, error } = await admin.from("careers").select("*").eq("id", id).maybeSingle();
      if (error) throw new HttpError(503, "Impossible de charger cette carrière.");
      if (!current || !current.member_ids.includes(account.id)) throw new HttpError(404, "Carrière introuvable.");
      if (current.version !== version) throw new HttpError(409, "La carrière a été modifiée sur un autre appareil.", { career: careerFromRow(current) });
      const { data: updated, error: updateError } = await admin.from("careers")
        .update({ data, version: version + 1, updated_at: new Date().toISOString() })
        .eq("id", id).eq("version", version).select("*").maybeSingle();
      if (updateError) throw new HttpError(503, "Impossible d'enregistrer la carrière.");
      if (updated) return { career: careerFromRow(updated) };
      const { data: latest } = await admin.from("careers").select("*").eq("id", id).maybeSingle();
      if (!latest) throw new HttpError(404, "Carrière introuvable.");
      throw new HttpError(409, "La carrière a été modifiée sur un autre appareil.", { career: careerFromRow(latest) });
    }

    const mode = body.mode;
    if (mode !== "solo" && mode !== "coop") throw new HttpError(400, "Mode de carrière invalide.");
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: created, error } = await admin.from("careers").insert({
        id,
        mode,
        owner_id: account.id,
        member_ids: [account.id],
        code: mode === "coop" ? newRoomCode() : null,
        version: 1,
        data
      }).select("*").single();
      if (!error) return { career: careerFromRow(created) };
      if (error.code !== "23505" || attempt === 4) throw new HttpError(503, "Impossible de créer la carrière.");
    }
  }

  if (action === "join") {
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: room, error } = await admin.from("careers").select("*").eq("code", code).eq("mode", "coop").maybeSingle();
      if (error) throw new HttpError(503, "Impossible de charger le salon.");
      if (!room) throw new HttpError(404, "Aucun salon ne correspond à ce code.");
      if (room.member_ids.includes(account.id)) return { career: careerFromRow(room) };
      if (room.member_ids.length >= 2) throw new HttpError(403, "Ce salon est déjà complet.");
      const { data: joined, error: joinError } = await admin.from("careers")
        .update({ member_ids: [...room.member_ids, account.id], version: room.version + 1, updated_at: new Date().toISOString() })
        .eq("id", room.id).eq("version", room.version).select("*").maybeSingle();
      if (joinError) throw new HttpError(503, "Impossible de rejoindre le salon.");
      if (joined) return { career: careerFromRow(joined) };
    }
    throw new HttpError(409, "Le salon vient d'être modifié. Réessaie.");
  }

  if (action === "delete") {
    const { data: career, error } = await admin.from("careers").select("owner_id").eq("id", body.id).maybeSingle();
    if (error) throw new HttpError(503, "Impossible de supprimer la carrière.");
    if (!career || career.owner_id !== account.id) throw new HttpError(403, "Seul le propriétaire peut supprimer cette carrière.");
    const { error: deleteError } = await admin.from("careers").delete().eq("id", body.id);
    if (deleteError) throw new HttpError(503, "Impossible de supprimer la carrière.");
    return { deleted: true };
  }

  throw new HttpError(400, "Action de carrière inconnue.");
}

Deno.serve(async request => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
    return jsonResponse({}, 200, origin);
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse({ error: "Origine non autorisée." }, 403, null);
  if (request.method !== "POST") return jsonResponse({ error: "Méthode non autorisée." }, 405, origin);
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Requête trop volumineuse." }, 413, origin);
  }

  try {
    const admin = requireSupabase();
    const body: Record<string, unknown> = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Requête invalide.");

    if (body.action === "signup") return jsonResponse(await signUp(request, body, admin), 200, origin);
    if (body.action === "login") return jsonResponse(await signIn(request, body, admin), 200, origin);

    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    if (body.action === "session") {
      const account = await accountForToken(admin, token);
      return jsonResponse({ accountId: account.id }, 200, origin);
    }
    if (body.action === "logout") {
      const account = await accountForToken(admin, token);
      const { error } = await admin.from("code_sessions").delete()
        .eq("token_hash", await sha256(token)).eq("account_id", account.id);
      if (error) throw new HttpError(503, "Impossible de fermer la session serveur.");
      return jsonResponse({ loggedOut: true }, 200, origin);
    }

    const account = await accountForToken(admin, token);
    return jsonResponse(await handleCareer(body, account, admin), 200, origin);
  } catch (error) {
    if (error instanceof HttpError) return jsonResponse({ error: error.message, data: error.data }, error.status, origin);
    console.error("Grid Stories request failed", error);
    return jsonResponse({ error: "Erreur interne du serveur." }, 500, origin);
  }
});
