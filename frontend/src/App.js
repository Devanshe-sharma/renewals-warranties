import React from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  useNavigate,
  Navigate,
  useLocation,
} from "react-router-dom";

import Sidebar from "./components/sidebar";

import Dashboard from "./pages/dashboard";
import RenewalEventsPage from "./pages/Renewaleventspage";

import CategoriesPage from "./pages/categories";

import StatusRulesPage from "./pages/StatusRulesPage";

import TicketsPage from "./pages/tickets/TicketsPage";
import MyTicketsPage from "./pages/tickets/MyTicketsPage";
import TravelManagementPage from "./pages/travel/TravelManagementPage";
import SsoCallback from "./pages/SsoCallback";
import SsoLogout from "./pages/SsoLogout";
import AuthGate from "./components/AuthGate";
import RequireAccess from "./components/RequireAccess";

import { UserProvider } from "./context/UserContext";
import { LayoutProvider } from "./context/LayoutContext";
import { canAccessRenewalsArea } from "./utils/access";

import "./App.css";
import "./responsive.css";

function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();


  // /sso-callback and /sso-logout must render outside AuthGate: the callback
  // is what completes login (gating it would loop), and the logout page runs
  // unattended inside a hidden iframe from HR-Forms, so it must never itself
  // try to redirect anywhere.
  if (location.pathname === "/sso-callback" || location.pathname === "/sso-logout") {
    return (
      <Routes>
        <Route path="/sso-callback" element={<SsoCallback />} />
        <Route path="/sso-logout" element={<SsoLogout />} />
      </Routes>
    );
  }

  return (
    <AuthGate>
      <Sidebar />

      {/* Left margin for the sidebar is in responsive.css (.rw-main) so it
          drops to 0 when the sidebar collapses on small screens. */}
      <main className="rw-main">
        <Routes>
          <Route
            path="/"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <Dashboard />
              </RequireAccess>
            }
          />

          <Route
            path="/renewals"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <Dashboard />
              </RequireAccess>
            }
          />

          {/* New items are created inside Renewal Items now. */}
          <Route path="/new" element={<Navigate to="/?new=1" replace />} />

          <Route
            path="/updaterenewal"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <RenewalEventsPage />
              </RequireAccess>
            }
          />

          {/* Recording a renewal happens inside Renewals Records now. */}
          <Route path="/updaterenewal/record" element={<Navigate to="/updaterenewal?new=1" replace />} />

          <Route
            path="/categories"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <CategoriesPage />
              </RequireAccess>
            }
          />

          <Route
            path="/statusrules"
            element={
              <StatusRulesPage
                onBack={() =>
                  navigate("/")
                }
              />
            }
          />

          <Route
            path="/tickets"
            element={<TicketsPage />}
          />

          <Route
            path="/tickets/my"
            element={<MyTicketsPage />}
          />

          <Route path="/travel" element={<TravelManagementPage />} />

          {/* The request form now lives inside Travel Management. */}
          <Route path="/travel/request" element={<Navigate to="/travel?new=1" replace />} />
        </Routes>
      </main>

      <style>{`
        * {
          box-sizing: border-box;
        }

        input:focus,
        select:focus,
        textarea:focus {
          border-color: var(--lime-600, #aebf4c) !important;

          box-shadow:
            0 0 0 3px rgba(194, 212, 94, 0.35) !important;
        }

        ::-webkit-scrollbar {
          width: 5px;
          height: 5px;
        }

        ::-webkit-scrollbar-thumb {
          background: #D1D5DB;
          border-radius: 3px;
        }

        ::-webkit-scrollbar-track {
          background: transparent;
        }

      `}</style>
    </AuthGate>
  );
}

export default function App() {
  return (
    <UserProvider>
      <BrowserRouter>
        <div
          style={{
            fontFamily:
              "'Outfit', -apple-system, BlinkMacSystemFont, sans-serif",

            background: "#F3F4F6",

            minHeight: "100vh",
          }}
        >
          <link
            href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap"
            rel="stylesheet"
          />

          <LayoutProvider>
            <AppContent />
          </LayoutProvider>
        </div>
      </BrowserRouter>
    </UserProvider>
  );
}