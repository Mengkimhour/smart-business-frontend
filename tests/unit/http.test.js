import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http } from "../../src/services/http.js";
import { api, API_URL, requestKey, tokenStore, UNAUTHORIZED_EVENT, USE_MOCK } from "../../src/services/api.js";

const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const onUnauthorized = vi.fn();

beforeEach(() => {
  globalThis.fetch = vi.fn();
  onUnauthorized.mockReset();
  window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
});
afterEach(() => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized));

describe("API selection", () => {
  it("uses the real API unless demo mode is switched on", () => {
    expect(USE_MOCK).toBe(false);
    expect(API_URL).toBe("http://api.test/api/v1");
  });

  it("sends list filters with the names that the server knows", async () => {
    fetch.mockResolvedValue(answer(200, { success: true, data: [{ id: 1 }], meta: { total: 7, current_page: 2, per_page: 5 } }));
    const result = await api.list("products", { page: 2, perPage: 5, search: "tea", sort: { key: "name", dir: "asc" }, filters: { branch_id: 3, status: "" } });
    const url = new URL(fetch.mock.calls[0][0]);
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: "2", per_page: "5", search: "tea", sort_by: "name", sort_dir: "asc", branch_id: "3" });
    expect(result).toEqual({ data: [{ id: 1 }], total: 7, page: 2, perPage: 5 });
  });
});

describe("session", () => {
  it("ends the session when the server refuses the token", async () => {
    tokenStore.set("old");
    fetch.mockResolvedValue(answer(401, { success: false, message: "Unauthenticated." }));
    await expect(http.get("/orders")).rejects.toMatchObject({ status: 401 });
    expect(tokenStore.get()).toBeNull();
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("does not sign out on a wrong password", async () => {
    fetch.mockResolvedValue(answer(401, { success: false, message: "Invalid email or password." }));
    await expect(api.login({ email: "a", password: "b" })).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("ignores a late 401 of an older session", async () => {
    tokenStore.set("old");
    let finish;
    fetch.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const request = http.get("/slow");
    tokenStore.set("new");
    finish(answer(401, {}));
    await expect(request).rejects.toMatchObject({ status: 401 });
    expect(tokenStore.get()).toBe("new");
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("keeps the session when there is no connection", async () => {
    tokenStore.set("token");
    fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(http.get("/auth/me")).rejects.toMatchObject({ status: 0 });
    expect(tokenStore.get()).toBe("token");
  });
});

describe("sign-out", () => {
  it("removes the token before the server answers and never touches the next session", async () => {
    tokenStore.set("old");
    let finish;
    fetch.mockReturnValue(new Promise((done) => (finish = done)));
    const leaving = api.logout();
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer old");
    expect(tokenStore.get()).toBeNull();
    tokenStore.set("new");
    finish(answer(200, { success: true, data: null }));
    await leaving;
    expect(tokenStore.get()).toBe("new");
  });
});

describe("requests", () => {
  it("sends the same read only once at a time, but again after a write", async () => {
    fetch.mockImplementation(async () => answer(200, { success: true, data: [] }));
    await Promise.all([http.get("/a"), http.get("/a")]);
    expect(fetch).toHaveBeenCalledTimes(1);

    const before = http.get("/a");
    await http.post("/a", {});
    await Promise.all([before, http.get("/a")]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("makes a new key for every sale", () => {
    const keys = new Set(Array.from({ length: 50 }, requestKey));
    expect(keys.size).toBe(50);
    keys.forEach((key) => expect(key).toMatch(/^[\w-]{8,80}$/));
  });
});
