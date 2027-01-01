import { fireEvent, cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AppLayout from "@/components/layout/AppLayout";
import BackendStartPage from "@/pages/BackendStartPage";

const fetcher = vi.fn();
beforeEach(() => { fetcher.mockReset(); vi.stubGlobal("fetch", fetcher); });
afterEach(() => cleanup());
const page = () => <MemoryRouter initialEntries={["/backend-start"]}><Routes>
  <Route element={<AppLayout />}><Route path="/backend-start" element={<BackendStartPage />} /></Route>
</Routes></MemoryRouter>;

it("guides the six demonstration steps with working links and sends no request", () => {
  render(page());
  expect(screen.getByRole("heading", { level: 1, name: /Ringkasan dapur/ })).toBeVisible();
  fireEvent.click(screen.getByText("Panduan memulai dan batas pemakaian"));
  const steps = within(screen.getByRole("region", { name: "Enam langkah" })).getAllByRole("link");
  expect(steps.map(link => link.getAttribute("href"))).toEqual([
    "/backend-demo/ledger", "/backend-demo/data-quality", "/backend-distribution", "/backend-insights",
    "/backend-demo/evidence", "/backend-demo/export"]);
  expect(fetcher).not.toHaveBeenCalled();
});
it("states the research limits: synthetic, not BGN, HELD indicators, missing is not zero, no external AI", () => {
  render(page());
  fireEvent.click(screen.getByText('Panduan memulai dan batas pemakaian'));
  expect(screen.getByText(/bukan sistem resmi BGN, belum tervalidasi di lapangan/)).toBeVisible();
  expect(screen.getByText(/KPI OP-08, FI-02, NI-03 tetap HELD dan tidak dihitung/)).toBeVisible();
  expect(screen.getByText(/Missing, tidak diukur, dan nol terukur adalah tiga hal berbeda/)).toBeVisible();
  expect(screen.getByText(/bukan model AI; tidak ada penyedia eksternal dan tidak ada yang disimpan/)).toBeVisible();
});
it("lists the start page, quality and Copilot entries in the primary navigation, start first", () => {
  render(page());
  const nav = screen.getByRole("navigation", { name: "Navigasi utama" });
  const labels = within(nav).getAllByRole("link").map(link => link.textContent?.trim());
  expect(labels[0]).toMatch(/Ringkasan dapur/);
  expect(labels.join("|")).toMatch(/Mutu Data/);
  expect(labels.join("|")).toMatch(/Insight & Copilot/);
  expect(within(nav).getByRole("link", { name: /Ringkasan dapur/ })).toHaveAttribute("aria-current", "page");
});
