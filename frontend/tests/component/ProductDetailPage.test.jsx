import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { ProductDetailPage } from "../../src/public/ProductDetailPage.jsx";
import { fetchPublishedProduct } from "../../src/public/publicApi.js";

vi.mock("../../src/public/publicApi.js", () => ({ fetchPublishedProduct: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key }) }));
vi.mock("../../src/public/components/FavoriteAction.jsx", () => ({ FavoriteAction: () => null }));
vi.mock("../../src/public/components/CommunityPanel.jsx", () => ({ CommunityPanel: () => null }));
vi.mock("../../src/public/useDocumentMeta.js", () => ({ useDocumentMeta: () => {} }));
afterEach(cleanup);

function showProduct(gallery) {
  fetchPublishedProduct.mockResolvedValue({ id: "chair", name: "Chair", gallery, thumbnailUrl: "/cover.webp" });
  render(<MemoryRouter initialEntries={["/products/chair"]}><Routes><Route path="/products/:id" element={<ProductDetailPage />} /></Routes></MemoryRouter>);
}

test("shows the product thumbnail when the gallery is empty", async () => {
  showProduct([]);
  expect((await screen.findByRole("img", { name: "Chair" })).getAttribute("src")).toBe("/cover.webp");
});

test("keeps authored gallery images ahead of the thumbnail", async () => {
  showProduct([{ id: "detail", url: "/detail.webp", altText: "Chair detail" }]);
  expect((await screen.findByRole("img", { name: "Chair detail" })).getAttribute("src")).toBe("/detail.webp");
  expect(screen.queryByRole("img", { name: "Chair" })).toBeNull();
});
