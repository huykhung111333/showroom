// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { ForgotPasswordPage, ResetPasswordPage } from "../../src/account/AccountRecoveryPages.jsx";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key }) }));
afterEach(cleanup);

test("keeps a safe return path through password recovery", async () => {
  const api = { forgotPassword: vi.fn().mockResolvedValue({}) };
  render(<ForgotPasswordPage api={api} returnTo="/products/chair" />);
  fireEvent.change(screen.getByLabelText("forgotPassword.emailLabel"), { target: { value: "customer@example.com" } });
  fireEvent.submit(screen.getByRole("button", { name: "forgotPassword.submit" }).closest("form"));

  await waitFor(() => expect(api.forgotPassword).toHaveBeenCalledWith("customer@example.com", "/products/chair"));
  expect(screen.getByRole("link", { name: "forgotPassword.backToLogin" }).getAttribute("href")).toBe("/account/login?returnTo=%2Fproducts%2Fchair");
});

test("returns to the original safe route after resetting a password", async () => {
  window.history.replaceState({}, "", "/account/reset-password?token=reset-token&returnTo=%2Fshowrooms%2Fstudio");
  const api = { resetPassword: vi.fn().mockResolvedValue({}) };
  render(<ResetPasswordPage api={api} returnTo="/account" />);
  fireEvent.change(document.getElementById("newPassword"), { target: { value: "correct-horse-battery" } });
  fireEvent.submit(screen.getByRole("button", { name: "resetPassword.submit" }).closest("form"));

  await waitFor(() => expect(api.resetPassword).toHaveBeenCalledWith("reset-token", "correct-horse-battery"));
  expect(screen.getByRole("link", { name: "resetPassword.loginLink" }).getAttribute("href")).toBe("/account/login?returnTo=%2Fshowrooms%2Fstudio");
});
