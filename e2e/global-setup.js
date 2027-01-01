import fs from "node:fs";
import path from "node:path";
import { API, TOKENS, USERS, password } from "./helpers.js";

/** One sign-in per role. The API allows only a few sign-ins per minute. */
export default async function globalSetup() {
  const entries = await Promise.all(
    Object.entries(USERS).map(async ([role, email]) => {
      const res = await fetch(`${API}/auth/login`, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ email, password: password() }) }).catch((e) => {
        throw new Error(`The API at ${API} does not answer. Start it first (README.md, "Browser tests"). ${e.message}`);
      });
      const json = await res.json();
      if (!res.ok) throw new Error(`Sign-in of ${email} failed: ${json.message}`);
      return [role, json.data.token];
    })
  );
  fs.mkdirSync(path.dirname(TOKENS), { recursive: true });
  fs.writeFileSync(TOKENS, JSON.stringify(Object.fromEntries(entries)), { mode: 0o600 });
}
