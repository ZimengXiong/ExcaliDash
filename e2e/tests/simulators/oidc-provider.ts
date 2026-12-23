import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

export const OIDC_CLIENT_ID = "excalidash-simulator";
export const OIDC_CLIENT_SECRET = "excalidash-simulator-secret";
const SESSION_COOKIE = "sim-idp-session";

type Grant = { nonce: string; challenge: string; redirectUri: string };

export type OidcProvider = {
  issuer: string;
  grants(): number;
  stop(): Promise<void>;
};

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

const readBody = async (request: http.IncomingMessage): Promise<string> => {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body;
};

export const startOidcProvider = async (user: {
  subject: string;
  email: string;
  name: string;
}): Promise<OidcProvider> => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const jwk = {
    ...publicKey.export({ format: "jwk" }),
    kid: "simulator",
    alg: "RS256",
    use: "sig",
  };
  const sessions = new Set<string>();
  const codes = new Map<string, Grant>();
  let issuer = "";
  let grants = 0;

  const idToken = (nonce: string) => {
    const now = Math.floor(Date.now() / 1000);
    const content = `${encode({ alg: "RS256", kid: "simulator", typ: "JWT" })}.${encode(
      {
        iss: issuer,
        aud: OIDC_CLIENT_ID,
        sub: user.subject,
        email: user.email,
        email_verified: true,
        name: user.name,
        nonce,
        iat: now,
        exp: now + 300,
      },
    )}`;
    return `${content}.${sign("RSA-SHA256", Buffer.from(content), privateKey).toString("base64url")}`;
  };

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", issuer);
    const session = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(
      request.headers.cookie ?? "",
    )?.[1];
    const json = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const redirect = (location: string, cookie?: string) => {
      response.writeHead(302, {
        Location: location,
        ...(cookie ? { "Set-Cookie": cookie } : {}),
      });
      response.end();
    };
    const authorize = (parameters: URLSearchParams, cookie?: string) => {
      const redirectUri = parameters.get("redirect_uri") ?? "";
      const code = randomUUID();
      codes.set(code, {
        nonce: parameters.get("nonce") ?? "",
        challenge: parameters.get("code_challenge") ?? "",
        redirectUri,
      });
      grants += 1;
      const target = new URL(redirectUri);
      target.searchParams.set("code", code);
      target.searchParams.set("state", parameters.get("state") ?? "");
      redirect(target.toString(), cookie);
    };

    if (url.pathname === "/.well-known/openid-configuration") {
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        end_session_endpoint: `${issuer}/logout`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.pathname === "/jwks") return json(200, { keys: [jwk] });
    if (url.pathname === "/authorize") {
      if (session && sessions.has(session)) return authorize(url.searchParams);
      response.writeHead(200, { "Content-Type": "text/html" });
      return response.end(
        `<!doctype html><title>Simulator IdP</title><link rel="icon" href="data:,"><form method="post" action="/login"><input type="hidden" name="request" value="${encodeURIComponent(url.search)}"><button>Sign in to IdP</button></form>`,
      );
    }
    if (url.pathname === "/login" && request.method === "POST") {
      const form = new URLSearchParams(await readBody(request));
      const created = randomUUID();
      sessions.add(created);
      return authorize(
        new URLSearchParams(decodeURIComponent(form.get("request") ?? "")),
        `${SESSION_COOKIE}=${created}; Path=/; HttpOnly; SameSite=Lax`,
      );
    }
    if (url.pathname === "/token" && request.method === "POST") {
      const form = new URLSearchParams(await readBody(request));
      const code = form.get("code") ?? "";
      const grant = codes.get(code);
      codes.delete(code);
      const credentials = Buffer.from(
        (request.headers.authorization ?? "").replace(/^Basic /, ""),
        "base64",
      ).toString();
      const challenge = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      if (
        !grant ||
        grant.challenge !== challenge ||
        grant.redirectUri !== form.get("redirect_uri") ||
        credentials !== `${OIDC_CLIENT_ID}:${OIDC_CLIENT_SECRET}`
      ) {
        return json(400, { error: "invalid_grant" });
      }
      return json(200, {
        access_token: randomUUID(),
        token_type: "Bearer",
        expires_in: 300,
        id_token: idToken(grant.nonce),
      });
    }
    if (url.pathname === "/logout") {
      if (session) sessions.delete(session);
      const returnTo = url.searchParams.get("post_logout_redirect_uri");
      const expired = `${SESSION_COOKIE}=; Path=/; Max-Age=0`;
      if (returnTo) return redirect(returnTo, expired);
      response.writeHead(200, {
        "Content-Type": "text/html",
        "Set-Cookie": expired,
      });
      return response.end(
        `<!doctype html><title>Signed out of IdP</title><link rel="icon" href="data:,"><h1>Signed out of IdP</h1>`,
      );
    }
    json(404, { error: "not_found" });
  });

  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    issuer,
    grants: () => grants,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
};
