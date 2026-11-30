import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { ProtectedRoute } from "./components/layout/ProtectedRoute";
import { useSessionTimeout } from "./hooks/useSessionTimeout";
import CustomerNav from "./components/layout/CustomerNav";
import Footer from "./components/layout/Footer";
import Sidebar from "./components/layout/Sidebar";
import { LogoutAnimation } from "./components/layout/LogoutAnimation";
import { ToastViewport } from "./components/ui/ToastViewport";
import UnlimitedSettings from "./pages/admin/UnlimitedSettings";
import CateringInquiry from "./pages/customer/CateringInquiry";
import CateringReservation from "./pages/customer/CateringReservation";
import CateringReservationIntro from "./pages/customer/CateringReservationIntro";
import Feedback from "./pages/customer/Feedback";
import CustomerHome from "./pages/customer/Home";
import Menu from "./pages/customer/Menu";
import ReserveHub from "./pages/customer/ReserveHub";
import TableReservationForm from "./pages/customer/TableReservationForm";
import ReservationStatus from "./pages/customer/ReservationStatus";
import PaymentReturn from "./pages/customer/PaymentReturn";
import PaymentPage from "./pages/customer/PaymentPage";
import TakeoutOrder from "./pages/customer/TakeoutOrder";
import InventoryPage from "./pages/staff/inventory";
import CateringOptionPhotos from "./pages/staff/inventory/CateringOptionPhotos";
import AnalyticsPage from "./pages/staff/analytics";
import Dashboard from "./pages/staff/Dashboard";
import SettingsPage from "./pages/staff/Settings";
import Login from "./pages/staff/Login";
import PosPage from "./pages/staff/pos";
import PosHistory from "./pages/staff/pos/PosHistory";
import DineInReservations from "./pages/staff/reservations/DineInReservations";
import CateringReservations from "./pages/staff/catering/CateringReservations";

const SIDEBAR_HIDDEN_KEY = "katana_sidebar_hidden";

function getInitialSidebarHidden() {
  const hiddenByDefault = window.matchMedia("(max-width: 759px)").matches;

  try {
    const stored = localStorage.getItem(SIDEBAR_HIDDEN_KEY);
    if (stored === "true") return true;
    if (stored === "false") return false;
  } catch (error) {
    console.error("Sidebar preference could not be read.", error);
  }

  return hiddenByDefault;
}

function StaffPage({ roles, children }: { roles: string[]; children: JSX.Element }) {
  useSessionTimeout();
  const [sidebarHidden, setSidebarHidden] = useState(getInitialSidebarHidden);
  const role = (localStorage.getItem("katana_role") ?? "staff").toLowerCase();

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", "light");
    return () => {
      document.documentElement.removeAttribute("data-theme");
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_HIDDEN_KEY, String(sidebarHidden));
    } catch (error) {
      console.error("Sidebar preference could not be saved.", error);
    }
  }, [sidebarHidden]);

  return (
    <ProtectedRoute allowedRoles={roles}>
      <div className="staff-page-shell min-h-screen bg-slate-100 text-slate-900">
        <Sidebar
          role={role}
          hidden={sidebarHidden}
          onToggle={() => setSidebarHidden((current) => !current)}
        />
        <div className="staff-layout-viewport">
          <div className={`staff-layout-content${sidebarHidden ? " is-sidebar-hidden" : ""}`}>
            {children}
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}

function HomeCustomerLayout({ children }: { children: JSX.Element }) {
  const location = useLocation();
  const transitionedFromMenu = Boolean(
    (location.state as { menuPageTransition?: boolean } | null)?.menuPageTransition
  );

  return (
    <div className={`customer-app pb-8 md:pb-0${transitionedFromMenu ? " customer-home-fade-in" : ""}`}>
      <CustomerNav />
      {children}
    </div>
  );
}

function InnerCustomerLayout({ children }: { children: JSX.Element }) {
  return (
    <div className="customer-app pb-8 md:pb-0">
      <CustomerNav visible={false} />
      {children}
    </div>
  );
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<HomeCustomerLayout><><CustomerHome /><Footer /></></HomeCustomerLayout>} />
        <Route path="/menu" element={<InnerCustomerLayout><Menu /></InnerCustomerLayout>} />
        <Route path="/takeout" element={<InnerCustomerLayout><TakeoutOrder /></InnerCustomerLayout>} />
        <Route path="/reserve" element={<InnerCustomerLayout><ReserveHub /></InnerCustomerLayout>} />
        <Route path="/reserve/book" element={<InnerCustomerLayout><TableReservationForm /></InnerCustomerLayout>} />
        <Route path="/reservation/status" element={<InnerCustomerLayout><ReservationStatus /></InnerCustomerLayout>} />
        <Route path="/payment/return" element={<InnerCustomerLayout><PaymentReturn /></InnerCustomerLayout>} />
        <Route path="/payment/:reference" element={<InnerCustomerLayout><PaymentPage /></InnerCustomerLayout>} />
        <Route path="/catering" element={<InnerCustomerLayout><CateringReservationIntro /></InnerCustomerLayout>} />
        <Route path="/catering/book" element={<InnerCustomerLayout><CateringReservation /></InnerCustomerLayout>} />
        <Route path="/catering/inquiry" element={<InnerCustomerLayout><CateringInquiry /></InnerCustomerLayout>} />
        <Route path="/feedback" element={<InnerCustomerLayout><Feedback /></InnerCustomerLayout>} />
        <Route path="/staff/login" element={<Login />} />
        <Route path="/staff/dashboard" element={<StaffPage roles={["admin", "inventory_manager", "cashier", "receptionist", "event_coordinator", "chef"]}><Dashboard /></StaffPage>} />
        <Route path="/staff/inventory" element={<StaffPage roles={["admin", "inventory_manager"]}><InventoryPage /></StaffPage>} />
        <Route path="/staff/inventory/read-only" element={<StaffPage roles={["admin", "inventory_manager", "chef"]}><InventoryPage readOnly /></StaffPage>} />
        <Route path="/staff/pos" element={<StaffPage roles={["admin", "cashier"]}><PosPage /></StaffPage>} />
        <Route path="/staff/pos/dining" element={<Navigate to="/staff/pos" replace />} />
        <Route path="/staff/kitchen" element={<Navigate to="/staff/pos" replace />} />
        <Route path="/staff/takeout" element={<Navigate to="/staff/reservations?view=pickup" replace />} />
        <Route path="/staff/pos/history" element={<StaffPage roles={["admin", "cashier"]}><PosHistory /></StaffPage>} />
        <Route path="/staff/pos/unlimited-settings" element={<StaffPage roles={["admin"]}><UnlimitedSettings /></StaffPage>} />
        <Route path="/admin/unlimited-settings" element={<Navigate to="/staff/pos/unlimited-settings" replace />} />
        <Route path="/staff/settings" element={<StaffPage roles={["admin"]}><SettingsPage /></StaffPage>} />
        <Route path="/staff/analytics" element={<StaffPage roles={["admin", "inventory_manager"]}><AnalyticsPage /></StaffPage>} />
        <Route
          path="/staff/reservations"
          element={
            <StaffPage roles={["admin", "receptionist", "cashier", "event_coordinator", "chef"]}>
              <DineInReservations />
            </StaffPage>
          }
        />
        <Route path="/staff/reservations/pending" element={<Navigate to="/staff/reservations" replace />} />
        <Route path="/staff/reservations/calendar" element={<Navigate to="/staff/reservations" replace />} />
        <Route
          path="/staff/catering"
          element={
            <StaffPage roles={["admin", "event_coordinator"]}>
              {localStorage.getItem("katana_role")?.toLowerCase() === "event_coordinator"
                ? <DineInReservations />
                : <CateringReservations />}
            </StaffPage>
          }
        />
        <Route
          path="/staff/catering/photos"
          element={
            <StaffPage roles={["admin"]}>
              <CateringOptionPhotos />
            </StaffPage>
          }
        />
        <Route path="/staff/catering/dashboard" element={<Navigate to="/staff/catering" replace />} />
        <Route
          path="*"
          element={
            <main className="flex min-h-screen flex-col items-center justify-center gap-4">
              <h1 className="text-2xl font-semibold">Page not found</h1>
              <Link className="text-red-700 underline" to="/">
                Go home
              </Link>
            </main>
          }
        />
      </Routes>
      <LogoutAnimation />
      <ToastViewport />
    </>
  );
}
