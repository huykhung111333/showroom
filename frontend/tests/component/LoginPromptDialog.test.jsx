// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { LoginPromptDialog } from "../../src/public/components/LoginPromptDialog.jsx";

afterEach(cleanup);

test("waits for contextual completion before re-enabling the login form", async () => {
  let finish;
  const onAuthenticated = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  render(<LoginPromptDialog api={{ login: vi.fn().mockResolvedValue({ user: { id: "customer" } }) }} description="Save this item" loginLabel="Sign in" onAuthenticated={onAuthenticated} onClose={vi.fn()} returnTo="/products/chair" title="Favorite" />);

  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "customer@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-horse-battery" } });
  fireEvent.submit(screen.getByRole("button", { name: "Sign in" }).closest("form"));

  await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("button", { name: "Signing in…" }).disabled).toBe(true);
  finish();
  await waitFor(() => expect(screen.getByRole("button", { name: "Sign in" }).disabled).toBe(false));
});

test("starts at email and traps keyboard focus through every form control", () => {
  render(<LoginPromptDialog api={{ login: vi.fn() }} description="Save this item" loginLabel="Sign in" onClose={vi.fn()} returnTo="/products/chair" title="Favorite" />);
  const email = screen.getByLabelText("Email");
  const close = screen.getByRole("button", { name: "×" });
  expect(document.activeElement).toBe(email);
  close.focus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(document.activeElement).toBe(email);
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(close);
});

test("does not continue a contextual action after the prompt is cancelled during login", async () => {
  let completeLogin;
  const onAuthenticated = vi.fn();
  const onClose = vi.fn();
  render(<LoginPromptDialog api={{ login: vi.fn(() => new Promise((resolve) => { completeLogin = resolve; })) }} description="Save this item" loginLabel="Sign in" onAuthenticated={onAuthenticated} onClose={onClose} returnTo="/products/chair" title="Favorite" />);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "customer@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-horse-battery" } });
  fireEvent.submit(screen.getByRole("button", { name: "Sign in" }).closest("form"));
  fireEvent.keyDown(document, { key: "Escape" });
  completeLogin({ user: { accountType: "CUSTOMER" } });
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(onAuthenticated).not.toHaveBeenCalled();
});
