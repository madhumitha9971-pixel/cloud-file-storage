import React from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppProvider, useApp } from "./context/AppContext";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { SharedLinkPage } from "./pages/SharedLinkPage";

function HomeGate() {
  const { user, loadingAuth } = useApp();
  if (loadingAuth) return <div className="min-h-screen flex items-center justify-center text-sm">Loading...</div>;
  return user ? <DashboardPage /> : <AuthPage />;
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/share/:token" element={<SharedLinkPage />} />
          <Route path="*" element={<HomeGate />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
