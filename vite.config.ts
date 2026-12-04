import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const profile = loadEnv(mode, '.', '').VITE_ND_DISTRIBUTION_PROFILE || 'direct';
  if (profile !== 'direct' && profile !== 'store') {
    throw new Error(`Unsupported VITE_ND_DISTRIBUTION_PROFILE=${profile}`);
  }
  const sourceRoot = new URL('./src/components/settings/', import.meta.url).pathname;
  const developerSupportModule = profile === 'store'
    ? `${sourceRoot}NoDeveloperSupportSection.tsx`
    : `${sourceRoot}DeveloperSupportSection.tsx`;

  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@nd-developer-support': developerSupportModule,
      },
    },
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
      watch: {
        ignored: ["**/src-tauri/**"],
      },
    },
  };
});
