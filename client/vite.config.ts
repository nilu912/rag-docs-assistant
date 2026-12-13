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
        if (req.url) {
          const [pathname, query] = req.url.split("?");
          if (/\.(m?[jt]sx?)\.map$/i.test(pathname)) {
            res.statusCode = 404;
            res.end();
            return;
          }
          if (query && /\.map(?:$|&)/i.test(query)) {
            const cleanedQuery = query
              .split("&")
              .filter((part) => !/\.map$/i.test(part))
              .join("&");
            req.url = cleanedQuery ? `${pathname}?${cleanedQuery}` : pathname;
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
    allowedHosts: ["lexusnc.me"],
  },
});
