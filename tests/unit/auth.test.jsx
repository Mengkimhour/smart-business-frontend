import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../src/App.jsx";
import { api, ApiError, tokenStore } from "../../src/services/api.js";
import en from "../../src/i18n/en.js";

const user = { id: 5, name: "Dara Sok", email: "dara@example.test", role: { name: "Cashier", slug: "sales" }, permissions: ["customers.view"] };

beforeEach(() => {
  vi.spyOn(api, "getPublicSettings").mockResolvedValue({ business_name: "Test Shop" });
  vi.spyOn(api, "getSettingsContext").mockResolvedValue({ business_name: "Test Shop", currency: "USD", exchange_rate: 4000, tax_rate: 10 });
  vi.spyOn(api, "getPreferences").mockResolvedValue({});
  vi.spyOn(api, "notifications").mockResolvedValue([]);
  vi.spyOn(api, "list").mockResolvedValue({ data: [], total: 0 });
});

const signIn = async () => {
  await userEvent.type(await screen.findByLabelText(/^Email/), "dara@example.test");
  await userEvent.type(screen.getByLabelText(/^Password/), "secret-123");
  await userEvent.click(screen.getByRole("button", { name: en.auth.signIn }));
};

describe("saved session", () => {
  it("is removed when the server refuses it", async () => {
    tokenStore.set("old");
    window.location.hash = "#/customers";
    vi.spyOn(api, "me").mockRejectedValue(new ApiError(401, "Unauthenticated."));
    render(<App />);
    expect(await screen.findByText(en.auth.signInTitle)).toBeTruthy();
    expect(tokenStore.get()).toBeNull();
  });

  it("is kept when the server has a problem, and can be checked again", async () => {
    tokenStore.set("good");
    window.location.hash = "#/customers";
    const me = vi.spyOn(api, "me").mockRejectedValueOnce(new ApiError(503, "Down")).mockResolvedValue(user);
    render(<App />);
    expect(await screen.findByText(en.auth.sessionCheckFailed)).toBeTruthy();
    expect(tokenStore.get()).toBe("good");
    await userEvent.click(screen.getByRole("button", { name: en.common.tryAgain }));
    expect(await screen.findByRole("heading", { level: 1, name: en.customers.title })).toBeTruthy();
    expect(me).toHaveBeenCalledTimes(2);
  });
});

describe("sign in", () => {
  it("opens the page that the visitor wanted", async () => {
    window.location.hash = "#/customers?status=active";
    vi.spyOn(api, "login").mockResolvedValue({ user });
    render(<App />);
    await signIn();
    expect(await screen.findByRole("heading", { level: 1, name: en.customers.title })).toBeTruthy();
    expect(window.location.hash).toBe("#/customers?status=active");
  });

  it("explains a wrong password and an inactive account", async () => {
    window.location.hash = "#/login";
    vi.spyOn(api, "login").mockRejectedValueOnce(new ApiError(401, "Invalid email or password.")).mockRejectedValueOnce(new ApiError(403, "Your account is inactive."));
    render(<App />);
    await signIn();
    expect(await screen.findByText(en.auth.invalidCredentials)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: en.auth.signIn }));
    expect(await screen.findByText("Your account is inactive.")).toBeTruthy();
  });

  it("shows why Google sign-in was refused", async () => {
    window.location.hash = "#/login?error=invitation_required";
    render(<App />);
    expect(await screen.findByText(en.auth.invitationRequired)).toBeTruthy();
  });

  it("does not open a page without permission", async () => {
    tokenStore.set("good");
    window.location.hash = "#/users";
    vi.spyOn(api, "me").mockResolvedValue(user);
    render(<App />);
    expect(await screen.findByText(en.pages.forbidden)).toBeTruthy();
  });
});

describe("Google callback", () => {
  it("exchanges the code once and removes it from the address", async () => {
    window.location.hash = "#/auth/google/callback?code=abc123";
    const exchange = vi.spyOn(api, "googleExchange").mockResolvedValue({ token: "google-token" });
    vi.spyOn(api, "me").mockResolvedValue(user);
    render(<App />);
    await waitFor(() => expect(tokenStore.get()).toBe("google-token"));
    await waitFor(() => expect(window.location.hash).not.toContain("callback"));
    expect(window.location.href).not.toContain("abc123");
    expect(exchange).toHaveBeenCalledOnce();
  });

  it("shows a message when the code is too old", async () => {
    window.location.hash = "#/auth/google/callback?code=expired1";
    vi.spyOn(api, "googleExchange").mockRejectedValue(new ApiError(401, "Invalid or expired code."));
    render(<App />);
    expect(await screen.findByText(en.auth.googleExpired)).toBeTruthy();
    expect(tokenStore.get()).toBeNull();
  });
});
