// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MemoryRouter } from "react-router";

import { CUSTOMER_SESSION_CHANGED_EVENT } from "../../src/account/accountApi.js";
import { FavoriteAction } from "../../src/public/components/FavoriteAction.jsx";
import { PublicAccountNav } from "../../src/public/components/PublicAccountNav.jsx";

afterEach(() => { cleanup(); sessionStorage.clear(); });

test("hides Favorite when the library capability is disabled", async () => {
  render(<FavoriteAction api={{ loadFavoriteState: vi.fn().mockResolvedValue({ status: "disabled", available: false, favorite: false }) }} t={(key) => key} targetId="chair" targetType="PRODUCT" />);
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
});

test("clears a favourite intent when its login prompt is cancelled", async () => {
  render(<FavoriteAction api={{ loadFavoriteState: vi.fn().mockResolvedValue({ status: "guest", available: false, favorite: false }) }} t={(key) => key} targetId="chair" targetType="PRODUCT" />);
  const favorite = await screen.findByRole("button");
  fireEvent.click(favorite);
  fireEvent.click(screen.getByRole("button", { name: "×" }));
  expect(sessionStorage.getItem("showroom.accountIntent")).toBeNull();
});

test("refreshes the account menu after same-tab login", async () => {
  let signedIn = false;
  const api = {
    hasCustomerSessionHint: () => signedIn,
    boot: vi.fn().mockResolvedValue({ capabilities: { accountProfileEnabled: true }, me: { user: { accountType: "CUSTOMER" } } }),
    logout: vi.fn(),
  };
  render(<MemoryRouter><PublicAccountNav api={api} labels={{ account: "Account", login: "Sign in", profile: "Profile", security: "Security", favorites: "Favorites", history: "History", community: "Community", privacy: "Privacy", logout: "Sign out" }} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  signedIn = true;
  window.dispatchEvent(new Event(CUSTOMER_SESSION_CHANGED_EVENT));
  await waitFor(() => expect(screen.getByText("Account")).toBeTruthy());
});
