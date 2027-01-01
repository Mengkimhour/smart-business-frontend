import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { api, dialog, openAs, password, unique, USERS } from "./helpers.js";

const signIn = async (page, email, secret) => {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: false }).first().fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
};

async function newUser(values = {}) {
  const email = `${unique("user").replace(" ", "-")}@example.test`;
  const secret = "First-pass-1";
  const me = await api("cashier").get("/auth/me");
  const [role_id, branch_id] = [me.role.id, me.branch_id];
  const user = await api("owner").post("/users", { name: "Test Person", email, role_id, branch_id, status: "active", password: secret, ...values });
  return { ...user, email, secret };
}

test("sign in, open the wanted page, sign out", async ({ page }) => {
  await page.goto("/#/customers?status=active");
  await signIn(page, USERS.cashier, "wrong-password");
  await expect(page.getByText("Invalid email or password.")).toBeVisible();

  await signIn(page, USERS.cashier, password());
  await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible();
  expect(page.url()).toContain("/customers?status=active");
  await dialog(page).getByRole("button", { name: "Continue" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible();

  const token = await page.evaluate(() => localStorage.getItem("sbs.token"));
  await page.getByRole("button", { name: /^Profile:/ }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page.getByRole("button", { name: /Sign in/ }).first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("sbs.token"))).toBeNull();
  // The old token no longer works on the server
  await expect.poll(async () => (await api(token).call("GET", "/auth/me")).status).toBe(401);
});

test("change the name and the password", async ({ page }) => {
  const user = await newUser();
  await page.goto("/#/profile");
  await signIn(page, user.email, user.secret);
  await dialog(page).getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Full name").fill("New Name");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(page.getByRole("banner").getByText("New Name")).toBeVisible();

  await page.getByLabel("Current password").fill(user.secret);
  await page.getByLabel("New password", { exact: false }).first().fill("short");
  await page.getByLabel("Confirm new password").fill("short");
  await page.getByRole("button", { name: /password/i }).last().click();
  await expect(page.getByText("Must be at least 8 characters.")).toBeVisible();
  await page.getByLabel("New password", { exact: false }).first().fill("Second-pass-2");
  await page.getByLabel("Confirm new password").fill("Second-pass-2");
  await page.getByRole("button", { name: /password/i }).last().click();
  await expect.poll(async () => (await api("x").call("POST", "/auth/login", { email: user.email, password: "Second-pass-2" })).status).toBe(200);
});

test("a deactivated user is signed out and cannot sign in again", async ({ page }) => {
  const user = await newUser();
  await page.goto("/#/customers");
  await signIn(page, user.email, user.secret);
  await dialog(page).getByRole("button", { name: "Continue" }).click();
  await api("owner").put(`/users/${user.id}`, { name: user.name, email: user.email, role_id: user.role_id, branch_id: user.branch_id, status: "inactive" });
  await page.reload();
  await signIn(page, user.email, user.secret);
  await expect(page.getByText("Your account is inactive.")).toBeVisible();
});

test("reset a forgotten password with the link from the email", async ({ page }) => {
  const log = process.env.E2E_MAIL_LOG;
  test.skip(!log, "E2E_MAIL_LOG is not set (Laravel log file of an API with MAIL_MAILER=log)");
  const user = await newUser();
  await page.goto("/#/forgot-password");
  await page.getByLabel("Email").fill(user.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();

  // The file is made with the first email
  const find = () => fs.existsSync(log) && fs.readFileSync(log, "utf8").match(new RegExp(`/#/reset-password\\?[^\\s"<\\])]*${encodeURIComponent(user.email).replace(/[.%]/g, "\\$&")}[^\\s"<\\])]*`))?.[0];
  await expect.poll(find).toBeTruthy();
  await page.goto(find().replace(/&amp;/g, "&"));
  await expect(page.getByLabel("Email")).toHaveValue(user.email);
  await page.getByLabel("New password", { exact: false }).first().fill("Reset-pass-3");
  await page.getByLabel("Confirm new password").fill("Reset-pass-3");
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await signIn(page, user.email, "Reset-pass-3");
  await expect(page.getByText("Signed in")).toBeVisible();
});

test.describe("each role sees only its own pages", () => {
  const pages = { "/users": "Users", "/reports": "Reports", "/purchases": "Purchases", "/expenses": "Expenses", "/sales": "Point of Sale" };
  const allowed = { admin: ["/users", "/reports", "/purchases", "/expenses", "/sales"], manager: ["/reports", "/purchases", "/expenses", "/sales"], accountant: ["/reports", "/purchases", "/expenses"], cashier: ["/sales"], inventorySR: ["/reports", "/purchases"] };
  for (const [role, open] of Object.entries(allowed)) {
    test(role, async ({ page }) => {
      await openAs(page, role, "/profile");
      const menu = page.getByRole("navigation", { name: "Main navigation" }).first();
      await expect(menu.getByRole("link").first()).toBeVisible();
      for (const path of Object.keys(pages)) {
        await page.goto(`/#${path}`);
        const denied = page.getByText("Access denied");
        if (open.includes(path)) {
          await expect(page.locator("main h1")).toBeVisible();
          await expect(denied).toHaveCount(0);
          await expect(menu.locator(`a[href="#${path}"]`)).toHaveCount(1);
        } else {
          await expect(denied).toBeVisible();
          await expect(menu.locator(`a[href="#${path}"]`)).toHaveCount(0);
        }
      }
    });
  }
});

test("an administrator cannot use the page to become owner", async ({ page }) => {
  await openAs(page, "admin", "/users");
  await page.getByRole("button", { name: /Add user/i }).click();
  const form = dialog(page);
  await form.getByLabel(/Full name/).fill("Bad Idea");
  await form.getByLabel(/^Email/).fill(`${unique("bad").replace(" ", "-")}@example.test`);
  await form.getByLabel(/^Role/).selectOption({ label: "Super Admin" });
  await form.getByLabel(/^Password/).fill("Long-enough-1");
  await form.getByLabel(/Confirm/).fill("Long-enough-1");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("This role cannot be assigned by business administrators.")).toBeVisible();
});

test("saved dashboard layout is the same on another device", async ({ browser }) => {
  const layout = { order: [], hidden: ["orders"], columns: 4, styles: {}, widths: {} };
  const me = await api("accountant").get("/auth/me");
  await api("accountant").put(`/preferences/sbs.dashboard.${me.id}`, { value: layout });
  const page = await (await browser.newContext()).newPage();
  await openAs(page, "accountant", "/");
  await expect(page.locator("main").getByText("Total revenue")).toBeVisible();
  expect(await page.evaluate((id) => JSON.parse(localStorage.getItem(`sbs.dashboard.${id}`)).columns, me.id)).toBe(4);
  await page.context().close();
});


test("an invited person joins with the role and branch of the invitation", async ({ page, browser }) => {
  const email = `${unique("invited").replace(" ", "-")}@example.test`;
  await openAs(page, "owner", "/users");
  await page.getByRole("button", { name: "Invitations" }).click();
  const box = dialog(page);
  await box.getByRole("button", { name: "Create invitation" }).click();
  await expect(box.getByText("This field is required.")).toHaveCount(3);
  // Nobody becomes an administrator with an invitation
  await expect(box.getByLabel("Role").getByRole("option", { name: /Admin/ })).toHaveCount(0);
  await box.getByLabel("Email").fill(USERS.cashier);
  await box.getByLabel("Role").selectOption({ label: "Sales / Cashier" });
  await box.getByLabel("Branch").selectOption({ index: 2 });
  const branch = await box.getByLabel("Branch").locator("option:checked").innerText();
  await box.getByRole("button", { name: "Create invitation" }).click();
  await expect(box.getByText("A user with this email already exists.")).toBeVisible();
  await box.getByLabel("Email").fill(email);
  await box.getByRole("button", { name: "Create invitation" }).click();
  const link = await box.getByLabel("Invitation link").inputValue();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByText(/as Sales \/ Cashier\./)).toBeVisible();
  await expect(guest.getByLabel("Email")).toHaveValue(email);
  await guest.getByLabel("Full name").fill("Invited Person");
  await guest.getByLabel("Password", { exact: false }).first().fill("Invited-pass-1");
  await guest.getByLabel("Confirm password").fill("Invited-pass-1");
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  await expect(guest.getByRole("banner").getByText("Invited Person")).toBeVisible();
  const me = await api(await guest.evaluate(() => localStorage.getItem("sbs.token"))).get("/auth/me");
  expect([me.role.slug, me.branch_name]).toEqual(["sales", branch]);

  // The link works once
  const late = await (await browser.newContext()).newPage();
  await late.goto(link);
  await expect(late.getByText("This invitation has already been used. Please sign in.")).toBeVisible();
});

test("a revoked invitation cannot be used, and a Google error is explained in the profile", async ({ page, browser }) => {
  const email = `${unique("revoked").replace(" ", "-")}@example.test`;
  const me = await api("cashier").get("/auth/me");
  const { token } = await api("owner").post("/auth/invitations", { email, role_id: me.role.id, branch_id: me.branch_id });
  await openAs(page, "owner", "/users");
  await page.getByRole("button", { name: "Invitations" }).click();
  await dialog(page).getByRole("listitem").filter({ hasText: email }).getByRole("button", { name: "Revoke" }).click();
  await expect(dialog(page).getByRole("listitem").filter({ hasText: email }).getByText("Revoked")).toBeVisible();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/#/invitation?token=${token}`);
  await expect(guest.getByText("This invitation is not valid.", { exact: false })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Join", exact: true })).toHaveCount(0);

  await openAs(page, "cashier", "/profile?google_error=google_already_linked");
  await expect(page.getByText("This Google account already belongs to a different user.")).toBeVisible();
  // A code from a foreign link connects nothing
  await openAs(page, "cashier", "/profile?google_code=made-up");
  await expect(page.getByText("This Google sign-in has expired. Please try again.")).toBeVisible();
  await expect(page.getByText("Not connected")).toBeVisible();
});
