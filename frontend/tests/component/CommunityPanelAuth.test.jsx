// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key, i18n: { language: "en" } }) }));
vi.mock("../../src/account/accountApi.js", () => ({ accountApi: { login: vi.fn().mockResolvedValue({ user: { id: "customer-1", accountType: "CUSTOMER" } }) } }));

import { CommunityPanel } from "../../src/public/components/CommunityPanel.jsx";

afterEach(cleanup);

test("allows an explicit review submission after contextual login", async () => {
  const customer = { user: { id: "customer-1", accountType: "CUSTOMER" } };
  const api = {
    getAvailability: vi.fn().mockResolvedValue({ available: true, customer: null }),
    list: vi.fn().mockResolvedValue({ data: [], nextCursor: null }),
    setCustomer: vi.fn().mockReturnValue(customer),
    create: vi.fn().mockResolvedValue({ id: "review-1", displayName: "Customer", rating: 5, body: "Great", createdAt: "2026-09-09T00:00:00Z" }),
  };
  render(<CommunityPanel api={api} kind="reviews" targetId="chair" />);
  const textarea = await screen.findByRole("textbox");
  fireEvent.change(textarea, { target: { value: "Great" } });
  fireEvent.click(screen.getByRole("button", { name: "community.submit" }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "customer@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-horse-battery" } });
  fireEvent.submit(screen.getByRole("button", { name: "nav.login" }).closest("form"));
  await waitFor(() => expect(api.setCustomer).toHaveBeenCalledWith(customer));
  fireEvent.click(screen.getByRole("button", { name: "community.submit" }));
  await waitFor(() => expect(api.create).toHaveBeenCalledWith("reviews", "chair", { rating: 5, body: "Great" }));
});
