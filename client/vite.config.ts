import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Prevents Vite 5.4's esbuild transform from failing with
 * `Invalid loader value: "map"` when a browser extension, proxy, or DevTools
 * appends a `.map` query suffix onto a `.ts`/`.tsx` module URL.
 */
function guardEsbuildMapLoader(): Plugin {
  return {
    name: "guard-esbuild-map-loader",
    enforce: "pre",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const request = req as unknown as { url?: string };
        const response = res as unknown as { statusCode: number; end: () => void };

        if (request.url) {
          const [pathname, query] = request.url.split("?");
          if (/\.(m?[jt]sx?)\.map$/i.test(pathname)) {
            response.statusCode = 404;
            response.end();
            return;
          }
          if (query && /\.map(?:$|&)/i.test(query)) {
            const cleanedQuery = query
              .split("&")
              .filter((part) => !/\.map$/i.test(part))
              .join("&");
            request.url = cleanedQuery ? `${pathname}?${cleanedQuery}` : pathname;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [guardEsbuildMapLoader(), react()],
  server: {
    port: 5173,
    allowedHosts: ["lexusnc.me"],
    proxy: {
      "/api": {
        target: "http://localhost:5050",
        changeOrigin: true,
      },
    },
  },
});
