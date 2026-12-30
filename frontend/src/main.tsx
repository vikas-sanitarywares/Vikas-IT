import React from "react";
import ReactDOM from "react-dom/client";
import { createHashRouter, Navigate, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import "./index.css";
import { AppShell } from "./components/AppShell";
import { AuthGate } from "./components/AuthGate";
import { TooltipProvider } from "./components/ui/primitives";
import Overview from "./pages/Overview";
import Inventory from "./pages/Inventory";
import ProductPage from "./pages/Product";
import StockMovement from "./pages/StockMovement";
import ReservationsPage from "./pages/Reservations";
import HistoryPage from "./pages/History";
import StockCountPage from "./pages/StockCount";
import CountHistoryPage from "./pages/CountHistory";
import GstComparePage from "./pages/GstCompare";
import { GstHistoryPage, GstSavedPage } from "./pages/GstHistory";
import SettingsPage from "./pages/Settings";
import { watchForUpdates } from "./lib/update";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 5_000 } },
});

// Hash URLs (#/inventory/12) so Flask only ever serves one page.
const router = createHashRouter([
  {
    element: <AppShell />,
    children: [
      { path: "/", element: <Overview /> },
      { path: "/inventory", element: <Inventory /> },
      { path: "/inventory/:id", element: <ProductPage /> },
      { path: "/stock-in", element: <StockMovement direction="IN" key="IN" /> },
      { path: "/stock-out", element: <StockMovement direction="OUT" key="OUT" /> },
      { path: "/reservations", element: <ReservationsPage /> },
      { path: "/stock-count", element: <StockCountPage /> },
      { path: "/stock-count/history", element: <CountHistoryPage /> },
      { path: "/history", element: <HistoryPage /> },
      { path: "/gst", element: <GstComparePage /> },
      { path: "/gst/history", element: <GstHistoryPage /> },
      { path: "/gst/history/:id", element: <GstSavedPage /> },
      { path: "/settings", element: <SettingsPage /> },
      { path: "/settings/:section", element: <SettingsPage /> },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
]);

// A published update loads by itself; opening another page is a good moment for it.
let page = router.state.location.pathname;
const watch = () => watchForUpdates((opened) => router.subscribe((s) => {
  if (s.location.pathname !== page) { page = s.location.pathname; opened(); }
}));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthGate>
          <RouterProvider router={router} />
        </AuthGate>
        {/* On a small screen the bottom holds the Confirm button. */}
        <Toaster position={window.innerWidth < 1024 ? "top-center" : "bottom-right"} offset={20} richColors closeButton toastOptions={{ style: { fontFamily: "var(--font-sans)", fontSize: 14 } }} />
      </TooltipProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
setTimeout(watch);   // after the first draw, so its pop-up has a place to show
