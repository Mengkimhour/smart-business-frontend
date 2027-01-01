import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../src/App.jsx";
import { usePolling } from "../../src/hooks/index.js";
import { api, ApiError, tokenStore } from "../../src/services/api.js";
import en from "../../src/i18n/en.js";

const user = { id: 1, name: "Dara Sok", email: "dara@example.test", role: { name: "Admin", slug: "admin" }, permissions: ["users.view", "users.create", "users.delete"] };
const invitation = (values) => ({ id: 7, email: "new@example.test", status: "pending", role: { name: "Cashier" }, branch: { name: "Main" }, expires_at: "2030-01-01T00:00:00Z", email_status: "queued", email_error: null, can_send_email: false, ...values });

beforeEach(() => {
  vi.spyOn(api, "getPublicSettings").mockResolvedValue({ business_name: "Test Shop" });
  vi.spyOn(api, "getSettingsContext").mockResolvedValue({ business_name: "Test Shop", currency: "USD", exchange_rate: 4000, tax_rate: 10 });
  vi.spyOn(api, "getPreferences").mockResolvedValue({});
  vi.spyOn(api, "notifications").mockResolvedValue([]);
  vi.spyOn(api, "branchOptions").mockResolvedValue([{ id: 4, name: "Main" }]);
  vi.spyOn(api, "me").mockResolvedValue(user);
  vi.spyOn(api, "list").mockImplementation(async (name) => ({
    data: name === "roles" ? [{ id: 3, name: "Cashier", slug: "sales" }] : [],
    total: 0,
  }));
});
afterEach(() => vi.useRealTimers());

const openDialog = async () => {
  tokenStore.set("good");
  window.location.hash = "#/users";
  const view = render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: en.invitations.title }));
  return { ...view, box: within(await screen.findByRole("dialog")) };
};

describe("polling", () => {
  it("waits longer each time, and stops when nothing is pending or the page closes", async () => {
    vi.useFakeTimers();
    const ask = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(null);
    const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
    const { rerender, unmount } = renderHook(({ key }) => usePolling(ask, key, { first: 1000, max: 2000 }), { initialProps: { key: "" } });
    await pass(60000);
    expect(ask).toHaveBeenCalledTimes(0);

    rerender({ key: "7" });
    await pass(1000);
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(1499);
    expect(ask).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(ask).toHaveBeenCalledTimes(2);
    await pass(2000);
    expect(ask).toHaveBeenCalledTimes(3);

    rerender({ key: "" });
    await pass(60000);
    expect(ask).toHaveBeenCalledTimes(3);

    rerender({ key: "8" });
    await pass(1000);
    unmount();
    await pass(60000);
    expect(ask).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("invitation emails", () => {
  it("shows the link at once and the result of the email later, without a reload", async () => {
    const list = vi.spyOn(api, "invitations").mockResolvedValueOnce([]).mockResolvedValue([invitation()]);
    vi.spyOn(api, "createInvitation").mockResolvedValue({ invitation: { id: 7, email: "new@example.test" }, token: "abc", email_status: "queued" });
    const status = vi.spyOn(api, "invitationEmailStatus").mockResolvedValueOnce([{ id: 7, email_status: "sending" }]).mockResolvedValue([{ id: 7, email_status: "sent", can_send_email: true }]);
    const { box } = await openDialog();

    await userEvent.type(box.getByLabelText(/^Email/), "new@example.test");
    await box.findByRole("option", { name: "Main" });
    await userEvent.selectOptions(box.getByLabelText(/^Role/), "3");
    await userEvent.selectOptions(box.getByLabelText(/^Branch/), "4");
    await userEvent.click(box.getByRole("button", { name: en.invitations.create }));

    expect((await box.findByLabelText(en.invitations.link)).value).toContain("#/invitation?token=abc");
    expect(box.getByText(en.invitations.onItsWay)).toBeTruthy();
    expect(await box.findByText(en.status.queued)).toBeTruthy();
    expect(await box.findByText(en.status.sending, {}, { timeout: 3000 })).toBeTruthy();
    expect(await box.findByText(en.status.sent, {}, { timeout: 4000 })).toBeTruthy();
    expect(box.getByText(en.invitations.sentHint)).toBeTruthy();
    expect(box.getByLabelText(en.invitations.link).value).toContain("token=abc");
    expect(status).toHaveBeenCalledWith([7]);
    expect(list).toHaveBeenCalledTimes(2);
  }, 12000);

  it("explains a failed email and sends it again once", async () => {
    vi.spyOn(api, "invitations").mockResolvedValue([invitation({ email_status: "failed", email_error: "login", can_send_email: true }), invitation({ id: 8, email: "old@example.test", email_status: null })]);
    let answer;
    const again = vi.spyOn(api, "resendInvitation").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    vi.spyOn(api, "invitationEmailStatus").mockResolvedValue([]);
    const { box } = await openDialog();

    expect(await box.findByText(en.status.failed)).toBeTruthy();
    expect(box.getByText(en.invitations.errors.login)).toBeTruthy();
    const button = box.getByRole("button", { name: en.invitations.retry });
    await userEvent.click(button);
    await userEvent.click(button);
    await act(async () => answer({ id: 7, email_status: "queued", email_error: null, can_send_email: false }));
    expect(again).toHaveBeenCalledTimes(1);
    expect(box.getByText(en.status.queued)).toBeTruthy();
    expect(box.queryByRole("button", { name: en.invitations.retry })).toBeNull();
  });
});

describe("forgot password", () => {
  const open = async () => {
    window.location.hash = "#/forgot-password";
    render(<App />);
    await userEvent.type(await screen.findByLabelText(/^Email/), "a@example.test");
  };

  it("sends one request for many clicks and shows a general answer", async () => {
    let answer;
    const ask = vi.spyOn(api, "forgotPassword").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await open();
    const form = screen.getByRole("button", { name: en.auth.sendResetLink }).closest("form");
    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    await act(async () => answer(null));
    expect(await screen.findByText(en.auth.resetLinkSentHint)).toBeTruthy();
    expect(screen.queryByText(/a@example\.test/)).toBeNull();
  });

  it("does not show success when the server has a problem, and can be sent again", async () => {
    const ask = vi.spyOn(api, "forgotPassword").mockRejectedValueOnce(new ApiError(500, "Down")).mockResolvedValue(null);
    await open();
    await userEvent.click(screen.getByRole("button", { name: en.auth.sendResetLink }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(en.auth.resetLinkSent)).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: en.auth.sendResetLink }));
    expect(await screen.findByText(en.auth.resetLinkSent)).toBeTruthy();
  });
});
