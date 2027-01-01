import { Suspense, lazy, useMemo } from "react";
import { Navigate, Route, Routes } from "react-router";
import { DemoStoreContext } from "./data/demoStoreContext";
import { createDemoStore } from "./data/demoStore";
import AppLayout from "./components/layout/AppLayout";
import DashboardPage from "./pages/DashboardPage";
import EventLedgerPage from "./pages/EventLedgerPage";
import EventDetailPage from "./pages/EventDetailPage";
import QuickCapturePage from "./pages/QuickCapturePage";
import ReviewAuditPage from "./pages/ReviewAuditPage";
import ExportPreviewPage from "./pages/ExportPreviewPage";
import BackendEventDetailPage from "./pages/BackendEventDetailPage";
import BackendCapturePage from "./pages/BackendCapturePage";
const BackendLedgerPage = lazy(() => import("./pages/BackendLedgerPage"));
const BackendDataQualityPage = lazy(() => import("./pages/BackendDataQualityPage"));
const BackendMembershipPage = lazy(() => import("./pages/BackendMembershipPage"));
const BackendMasterPage = lazy(() => import("./pages/BackendMasterPage"));
import BackendEvidencePage from "./pages/BackendEvidencePage";
import BackendReviewPage from "./pages/BackendReviewPage";
import BackendExportLivePage from "./pages/BackendExportLivePage";
const BackendOperationsPage = lazy(() => import("./pages/BackendOperationsPage"));
const BackendProductionPage = lazy(() => import("./pages/BackendProductionPage"));
const BackendDistributionPage = lazy(() => import("./pages/BackendDistributionPage"));
const BackendInsightsPage = lazy(() => import("./pages/BackendInsightsPage"));
const BackendStartPage = lazy(() => import("./pages/BackendStartPage"));
import BackendAuthBoundary from "./components/layout/BackendAuthBoundary";
const DataQualityDashboard = lazy(() => import("./components/dataquality/DataQualityDashboard").then(m => ({ default: m.DataQualityDashboard })));
import { dqFixtures } from "./data/dataquality/fixtures";
const ReferenceCatalog = lazy(() => import("./components/referencedata/ReferenceCatalog").then(m => ({ default: m.ReferenceCatalog })));
import { referenceFixtures } from "./data/referencedata/fixtures";
const EvidencePanel = lazy(() => import("./components/evidence/EvidencePanel").then(m => ({ default: m.EvidencePanel })));
import { evidenceFixtures } from "./data/evidence/fixtures";
import ProductShell from "./product/shell/ProductShell";
const HariOperasi = lazy(() => import("./product/screens/HariOperasi"));
const Ringkasan = lazy(() => import("./product/screens/Ringkasan"));
const Catat = lazy(() => import("./product/screens/Catat"));
const Riwayat = lazy(() => import("./product/screens/Riwayat"));
const EventDetail = lazy(() => import("./product/screens/EventDetail"));
const MutuData = lazy(() => import("./product/screens/MutuData"));
const Rekomendasi = lazy(() => import("./product/screens/Rekomendasi"));
const Analitik = lazy(() => import("./product/screens/Analitik"));
const LokalOperator = lazy(() => import("./product/screens/LokalOperator"));
const host = (name: "Akses" | "Bukti" | "Distribusi" | "Laporan" | "Penerimaan" | "Produksi" | "Referensi" | "Tinjauan") =>
  lazy(() => import("./product/screens/Hosts").then(m => ({ default: m[name] })));
const Akses = host("Akses"), Bukti = host("Bukti"), Distribusi = host("Distribusi"), Laporan = host("Laporan"),
  Penerimaan = host("Penerimaan"), Produksi = host("Produksi"), Referensi = host("Referensi"), Tinjauan = host("Tinjauan");

export default function App() {
  const store = useMemo(() => createDemoStore(), []);
  return (
    <DemoStoreContext.Provider value={store}>
      <Suspense fallback={<p role="status" className="p-6 text-sm">Memuat halaman…</p>}>
      <Routes>
        <Route element={<ProductShell />}>
          <Route path="/ringkasan" element={<Ringkasan />} />
          <Route path="/catat" element={<Catat />} />
          <Route path="/riwayat" element={<Riwayat />}><Route path=":eventId" element={<EventDetail />} /></Route>
          <Route path="/mutu-data" element={<MutuData />} />
          <Route path="/bukti" element={<Bukti />} />
          <Route path="/tinjauan" element={<Tinjauan />} />
          <Route path="/rekomendasi" element={<Rekomendasi />} />
          <Route path="/analitik" element={<Analitik />} />
          <Route path="/operasional/penerimaan" element={<Penerimaan />} />
          <Route path="/operasional/produksi" element={<Produksi />} />
          <Route path="/operasional/distribusi" element={<Distribusi />} />
          <Route path="/operasional/hari" element={<HariOperasi />} />
          <Route path="/lokal" element={<LokalOperator />} />
          <Route path="/laporan" element={<Laporan />} />
          <Route path="/pengaturan" element={<Navigate to="/pengaturan/akses" replace />} />
          <Route path="/pengaturan/akses" element={<Akses />} />
          <Route path="/pengaturan/referensi" element={<Referensi />} />
        </Route>
        <Route path="/" element={<Navigate to="/ringkasan" replace />} />
        <Route element={<AppLayout />}>
          <Route element={<BackendAuthBoundary />}>
            <Route path="/backend-start" element={<BackendStartPage />} />
            <Route path="/backend-demo" element={<BackendEventDetailPage />} />
            <Route path="/backend-demo/ledger" element={<BackendLedgerPage />} />
            <Route path="/backend-demo/data-quality" element={<BackendDataQualityPage />} />
            <Route path="/backend-demo/memberships" element={<BackendMembershipPage />} />
            <Route path="/backend-demo/master" element={<BackendMasterPage />} />
            <Route path="/backend-demo/evidence" element={<BackendEvidencePage />} />
            <Route path="/backend-demo/review" element={<BackendReviewPage />} />
            <Route path="/backend-demo/export" element={<BackendExportLivePage />} />
            <Route path="/backend-demo/capture" element={<BackendCapturePage />} />
            <Route path="/backend-demo/events/:eventId" element={<BackendEventDetailPage />} />
            <Route path="/backend-operations" element={<BackendOperationsPage />} />
            <Route path="/backend-production" element={<BackendProductionPage />} />
            <Route path="/backend-distribution" element={<BackendDistributionPage />} />
            <Route path="/backend-insights" element={<BackendInsightsPage />} />
          </Route>
          <Route path="/demo/data-quality" element={<DataQualityDashboard data={dqFixtures} />} />
          <Route path="/demo/master-data" element={<ReferenceCatalog items={referenceFixtures} />} />
          <Route path="/demo/evidence" element={
            <div className="space-y-6">
              <h1 className="text-2xl font-bold">Bukti &amp; provenance — fixture sintetis</h1>
              <p>Metadata contoh saja; bukan bukti backend atau ketersediaan berkas nyata. Verifikasi bukti bukan persetujuan pengukuran.</p>
              {evidenceFixtures.filter((item, index, items) => items.findIndex((other) =>
                other.targetKind === item.targetKind && other.targetId === item.targetId) === index).map((target) => (
                <EvidencePanel key={`${target.targetKind}:${target.targetId}`}
                  targetKind={target.targetKind} targetId={target.targetId}
                  items={evidenceFixtures.filter((item) => item.targetKind === target.targetKind && item.targetId === target.targetId)} />
              ))}
            </div>
          } />
          <Route path="/demo/export" element={
            <section role="status" className="space-y-3 rounded border bg-white p-4">
              <h1 className="text-2xl font-bold">Ekspor CSV — belum tersedia</h1>
              <p>Kandidat Export UI dan serializer tersedia, tetapi belum ada layanan ekspor backend terotorisasi. Halaman ini tidak meminta atau mengunduh berkas.</p>
              <p>authorization_enforced=false; pemeriksaan integritas bukan izin akses. Simulasi unduhan kandidat tidak diaktifkan di aplikasi ini.</p>
              <p>Kontrak izin, audit, revocation dan delivery tetap OPEN; XLSX belum didukung.</p>
            </section>
          } />
          <Route path="/contoh" element={<DashboardPage />} />
          <Route path="/events" element={<EventLedgerPage />} />
          <Route path="/events/:eventId" element={<EventDetailPage />} />
          <Route path="/capture" element={<QuickCapturePage />} />
          <Route path="/review" element={<ReviewAuditPage />} />
          <Route path="/export" element={<ExportPreviewPage />} />
        </Route>
      </Routes>
      </Suspense>
    </DemoStoreContext.Provider>
  );
}
