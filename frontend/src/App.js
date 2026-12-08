import React, { useState } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  useNavigate,
  useLocation,
} from "react-router-dom";

import Sidebar from "./components/sidebar";

import Dashboard from "./pages/dashboard";
import NewForm from "./pages/newform";
import UpdateForm from "./pages/updateform";
import RenewalEventsPage from "./pages/Renewaleventspage";

import CategoriesPage from "./pages/categories";

import StatusRulesPage from "./pages/StatusRulesPage";

import TicketsPage from "./pages/tickets/TicketsPage";
import MyTicketsPage from "./pages/tickets/MyTicketsPage";
import TravelRequestForm from "./pages/travel/TravelRequestForm";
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

  const [toast, setToast] = useState(null);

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

  const showToast = (
    msg,
    type = "success"
  ) => {
    setToast({ msg, type });

    setTimeout(() => {
      setToast(null);
    }, 3000);
  };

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
                <Dashboard
                  onNew={() =>
                    navigate("/new")
                  }
                  onNavigateUpdateForm={() =>
                    navigate(
                      "/updaterenewal"
                    )
                  }
                />
              </RequireAccess>
            }
          />

          <Route
            path="/renewals"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <Dashboard
                  onNew={() =>
                    navigate("/new")
                  }
                  onNavigateUpdateForm={() =>
                    navigate("/updaterenewal")
                  }
                />
              </RequireAccess>
            }
          />

          <Route
            path="/new"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <NewForm
                  onSave={(data) => {
                    showToast(
                      `"${data.item_name}" created!`
                    );

                    navigate("/");
                  }}
                  onCancel={() =>
                    navigate("/")
                  }
                />
              </RequireAccess>
            }
          />

          <Route
            path="/updaterenewal"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <RenewalEventsPage
                  onRecord={() =>
                    navigate(
                      "/updaterenewal/record"
                    )
                  }
                  onBack={() =>
                    navigate("/")
                  }
                />
              </RequireAccess>
            }
          />

          <Route
            path="/updaterenewal/record"
            element={
              <RequireAccess check={canAccessRenewalsArea}>
                <UpdateForm
                  onSave={(data) => {
                    showToast(
                      `Event ${data.event_id} recorded!`
                    );

                    navigate(
                      "/updaterenewal"
                    );
                  }}
                  onCancel={() =>
                    navigate(
                      "/updaterenewal"
                    )
                  }
                />
              </RequireAccess>
            }
          />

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

          <Route
            path="/travel"
            element={
              <TravelManagementPage
                onNew={() => navigate("/travel/request")}
              />
            }
          />

          <Route
            path="/travel/request"
            element={
              <TravelRequestForm
                onSave={(trip) => {
                  showToast(`${trip.travel_id} sent to ${trip.manager} for approval.`);
                  navigate("/travel");
                }}
                onCancel={() => navigate("/travel")}
              />
            }
          />
        </Routes>
      </main>

      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: 24,
            right: 24,
            maxWidth: "calc(100vw - 48px)",
            zIndex: 9999,

            background:
              toast.type ===
              "success"
                ? "#111827"
                : "#EF4444",

            color: "#fff",

            padding: "12px 20px",

            borderRadius: 10,

            fontSize: 14,
            fontWeight: 600,

            boxShadow:
              "0 4px 20px rgba(0,0,0,0.18)",

            display: "flex",
            alignItems: "center",
            gap: 10,

            animation:
              "toastIn 0.2s ease",
          }}
        >
          <span>
            {toast.type ===
            "success"
              ? "✓"
              : "✗"}
          </span>

          {toast.msg}
        </div>
      )}

      <style>{`
        * {
          box-sizing: border-box;
        }

        input:focus,
        select:focus,
        textarea:focus {
          border-color: #1976d2 !important;

          box-shadow:
            0 0 0 3px #1976d240 !important;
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

        @keyframes toastIn {
          from {
            transform: translateY(10px);
            opacity: 0;
          }

          to {
            transform: translateY(0);
            opacity: 1;
          }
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