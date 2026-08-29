// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";

const adminApi = vi.hoisted(() => ({
  changePassword: vi.fn(),
  fetchMe: vi.fn(),
  loginAdmin: vi.fn(),
  logoutAdmin: vi.fn(),
}));

vi.mock("../../src/admin/adminApi", () => adminApi);

Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: vi.fn().mockImplementation(() => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
});

const { AdminApp } = await import("../../src/admin/AdminApp.jsx");

function apiError(status, message = "Request failed") {
  return Object.assign(new Error(message), { status });
}

function renderAdmin() {
  return render(
    <AdminApp
      location={{ pathname: "/admin", search: "" }}
      navigate={vi.fn()}
    />,
  );
}

beforeEach(async () => {
  localStorage.clear();
  await i18next.changeLanguage("en");
  adminApi.fetchMe.mockReset();
  adminApi.loginAdmin.mockReset();
  adminApi.logoutAdmin.mockReset();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminApp authentication bootstrap", () => {
  test("always probes /me with empty local storage and shows login only after a 401", async () => {
    adminApi.fetchMe.mockRejectedValue(apiError(401, "Unauthorized"));

    renderAdmin();

    expect(adminApi.fetchMe).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "Admin sign in" })).toBeNull();
    expect(await screen.findByRole("heading", { name: "Admin sign in" })).toBeTruthy();
  });

  test("shows a retryable system state for 5xx instead of the login form", async () => {
    adminApi.fetchMe.mockRejectedValue(apiError(503, "Service unavailable"));

    renderAdmin();

    expect(await screen.findByRole("heading", { name: "Unable to verify your session" })).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("Admin service");
    expect(screen.queryByRole("heading", { name: "Admin sign in" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retry connection" })).toBeTruthy();
  });

  test("keeps a valid customer session and explains the Admin account mismatch", async () => {
    adminApi.fetchMe.mockRejectedValue(apiError(403, "Forbidden"));

    renderAdmin();

    expect((await screen.findByRole("alert")).textContent).toContain("customer session");
    expect(screen.queryByRole("heading", { name: "Admin sign in" })).toBeNull();
  });

  test("retry probes /me again and can transition to the anonymous login state", async () => {
    adminApi.fetchMe
      .mockRejectedValueOnce(apiError(503, "Service unavailable"))
      .mockRejectedValueOnce(apiError(401, "Unauthorized"));

    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Retry connection" }));

    await waitFor(() => expect(adminApi.fetchMe).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("heading", { name: "Admin sign in" })).toBeTruthy();
  });

  test("submits credentials that a password manager filled without input events", async () => {
    adminApi.fetchMe.mockRejectedValue(apiError(401, "Unauthorized"));
    adminApi.loginAdmin.mockResolvedValue({ user: { status: "ACTIVE" } });

    renderAdmin();

    const username = await screen.findByLabelText("Username");
    const password = screen.getByLabelText("Password");
    const signIn = screen.getByRole("button", { name: "Sign in" });

    // Password managers may set the native element value without emitting a
    // React change event. This deliberately avoids fireEvent.change().
    username.value = "autofilled-admin";
    password.value = "autofilled-password";

    expect(signIn.disabled).toBe(false);
    fireEvent.submit(username.closest("form"));

    await waitFor(() => {
      expect(adminApi.loginAdmin).toHaveBeenCalledWith("autofilled-admin", "autofilled-password");
    });
  });

  test("lets staff reveal and hide their password", async () => {
    adminApi.fetchMe.mockRejectedValue(apiError(401, "Unauthorized"));

    renderAdmin();

    const password = await screen.findByLabelText("Password");
    expect(password.type).toBe("password");

    fireEvent.click(screen.getByRole("button", { name: "Reveal entered characters" }));
    expect(password.type).toBe("text");

    fireEvent.click(screen.getByRole("button", { name: "Conceal entered characters" }));
    expect(password.type).toBe("password");
  });

  test("does not mimic a password before one is entered", async () => {
    adminApi.fetchMe.mockRejectedValue(apiError(401, "Unauthorized"));

    renderAdmin();

    const password = await screen.findByLabelText("Password");
    expect(password.value).toBe("");
    expect(password.getAttribute("placeholder")).toBeNull();
  });
});
