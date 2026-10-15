import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PublicAccountNav } from "../../src/public/components/PublicAccountNav.jsx";

vi.mock("../../src/i18n/LanguageSwitcher.jsx", () => ({
  LanguageSwitcher: () => <button type="button">Language</button>,
}));

afterEach(cleanup);
const labels = { login: "Sign in", account: "Account", profile: "Profile", security: "Security", privacy: "Privacy", favorites: "Favorites", history: "History", community: "Community", language: "Language", logout: "Sign out" };

describe("public account navigation", () => {
  it("keeps language selection and sign-in available without probing anonymous sessions", () => {
    const api = { hasCustomerSessionHint: () => false, boot: vi.fn() };
    render(<PublicAccountNav api={api} labels={labels} />);
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/account/login");
    expect(screen.getByRole("button", { name: "Language" })).toBeDefined();
    expect(api.boot).not.toHaveBeenCalled();
  });

  it("shows only enabled customer destinations and closes the menu with Escape", async () => {
    const api = {
      hasCustomerSessionHint: () => true,
      boot: vi.fn().mockResolvedValue({
        me: { user: { accountType: "CUSTOMER", displayName: "Demo Visitor", email: "demo@example.com" } },
        capabilities: { accountProfileEnabled: true, accountHistoryEnabled: false, accountLibraryEnabled: false },
      }),
    };
    const { container } = render(<PublicAccountNav api={api} labels={labels} />);
    await screen.findByRole("link", { name: "Profile" });
    expect(screen.queryByRole("link", { name: "Favorites" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Privacy" })).toBeNull();
    const menu = container.querySelector("details");
    menu.open = true;
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(menu.open).toBe(false);
    menu.open = true;
    fireEvent.pointerDown(document.body);
    expect(menu.open).toBe(false);
  });

  it("returns to the anonymous controls after signing out", async () => {
    const api = {
      hasCustomerSessionHint: () => true,
      boot: vi.fn().mockResolvedValue({ me: { user: { accountType: "CUSTOMER", displayName: "Demo" } }, capabilities: {} }),
      logout: vi.fn().mockResolvedValue(undefined),
    };
    const { container } = render(<PublicAccountNav api={api} labels={labels} />);
    await waitFor(() => expect(container.querySelector("details")).not.toBeNull());
    container.querySelector("details").open = true;
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("link", { name: "Sign in" });
    expect(api.logout).toHaveBeenCalledOnce();
  });
});
