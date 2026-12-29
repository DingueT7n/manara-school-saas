import { RouteBoundary } from "../routing/RouteBoundary";
import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const menuTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const sidebar = document.getElementById("sb");
    const main = document.getElementById("main");
    const media = window.matchMedia("(max-width: 980px)");
    if (!media.matches) { setSidebarOpen(false); return; }
    const controls = () => Array.from(sidebar?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? []).filter(element => element.getClientRects().length > 0);
    controls()[0]?.focus();
    if (main) main.inert = true;
    const closeOnResize = () => { if (!media.matches) setSidebarOpen(false); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setSidebarOpen(false); }
      if (event.key !== "Tab") return;
      const items = controls(); const first = items[0]; const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || !sidebar?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !sidebar?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    media.addEventListener("change", closeOnResize);
    return () => {
      if (main) main.inert = false;
      document.removeEventListener("keydown", onKey);
      media.removeEventListener("change", closeOnResize);
      if (media.matches) menuTrigger.current?.focus();
    };
  }, [sidebarOpen]);

  return (
    <div className={`app-shell${sidebarOpen ? " sidebar-open" : ""}`}>
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <button
        type="button"
        className="sidebar-backdrop"
        tabIndex={-1}
        aria-label="إغلاق القائمة"
        onClick={() => setSidebarOpen(false)}
      />
      <div id="main">
        <Topbar onMenu={() => setSidebarOpen(true)} menuOpen={sidebarOpen} menuTrigger={menuTrigger} />
        <div id="content">
          <RouteBoundary resetKey={location.pathname}>
            <Outlet key={location.pathname} />
          </RouteBoundary>
        </div>
      </div>
    </div>
  );
}