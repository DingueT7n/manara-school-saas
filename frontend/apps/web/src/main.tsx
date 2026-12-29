import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";
import "@fontsource-variable/noto-sans-arabic";
import { RouteBoundary } from "./app/routing/RouteBoundary";
import { isPlatformPath } from "./features/platform/session/platformSession";
const PlatformApp = React.lazy(() => import("./features/platform/pages/PlatformApp"));
import "./assets/styles.css";


const SchoolApp = React.lazy(() => import("./SchoolApp"));
const Demo = React.lazy(() => import("./features/dashboard/pages/Demo"));

function RootApplication() {
  const location = useLocation();
  const Page = location.pathname.replace(/\/$/, "") === "/demo" ? Demo
    : isPlatformPath(location.pathname) ? PlatformApp : SchoolApp;
  return <RouteBoundary resetKey={location.pathname}><Page /></RouteBoundary>;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <RootApplication />
    </BrowserRouter>
  </React.StrictMode>
);