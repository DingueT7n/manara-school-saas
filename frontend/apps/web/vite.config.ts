import { readdirSync, type Dirent } from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const MOBILE_ASSETS_MODULE_ID = "virtual:mobile-assets";
const RESOLVED_MOBILE_ASSETS_MODULE_ID = `\0${MOBILE_ASSETS_MODULE_ID}`;
const MOBILE_IMAGE_EXTENSIONS = new Set([".avif", ".gif", ".jpeg", ".jpg", ".png", ".svg", ".webp"]);
const MOBILE_APK_PUBLIC_URL = "/Mobile/APK/ManaratQuranApk.apk";

interface MobileAssetsManifest {
  images: string[];
  apk: string;
}

function toPublicUrl(relativePath: string): string {
  return `/Mobile/${relativePath
    .split(path.sep)
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

function scanMobileAssets(mobileDirectory: string): MobileAssetsManifest {
  const files: string[] = [];

  const visit = (directory: string, relativeDirectory = "") => {
    let entries: Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "ENOENT") return;
      throw error;
    }

    for (const entry of entries) {
      const relativePath = path.join(relativeDirectory, entry.name);
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolutePath, relativePath);
      else if (entry.isFile()) files.push(relativePath);
    }
  };

  visit(mobileDirectory);
  files.sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }));

  const images = files
    .filter((file) => MOBILE_IMAGE_EXTENSIONS.has(path.extname(file).toLowerCase()))
    .map(toPublicUrl);

  return {
    images,
    apk: files.map(toPublicUrl).includes(MOBILE_APK_PUBLIC_URL) ? MOBILE_APK_PUBLIC_URL : "",
  };
}

function mobileAssetsPlugin(): Plugin {
  const mobileDirectory = path.resolve(__dirname, "public/Mobile");

  return {
    name: "mobile-assets-manifest",
    resolveId(id) {
      return id === MOBILE_ASSETS_MODULE_ID ? RESOLVED_MOBILE_ASSETS_MODULE_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_MOBILE_ASSETS_MODULE_ID) return null;
      return `export default ${JSON.stringify(scanMobileAssets(mobileDirectory))};`;
    },
    configureServer(server) {
      const publicDirectory = path.resolve(__dirname, "public");
      server.watcher.add(publicDirectory);
      server.watcher.on("all", (_event, file) => {
        const relative = path.relative(mobileDirectory, path.resolve(file));
        if (relative.startsWith("..") || path.isAbsolute(relative)) return;
        const module = server.moduleGraph.getModuleById(RESOLVED_MOBILE_ASSETS_MODULE_ID);
        if (module) server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: "full-reload" });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backendUrl = env.VITE_BACKEND_URL || "http://127.0.0.1:8000";

  const platformUrl = env.VITE_PLATFORM_BACKEND_URL || "http://127.0.0.1:8001";

  return {
    plugins: [react(), mobileAssetsPlugin()],
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
    server: {
      port: 3000,
      proxy: {
        "/api/platform": { target: platformUrl, changeOrigin: true, secure: false },
        "/api": {
          target: backendUrl,
          changeOrigin: true,
          secure: false,
        },
        "/hubs": {
          target: backendUrl,
          changeOrigin: true,
          ws: true,
          secure: false,
        },
      },
    },
  };
});
