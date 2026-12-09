import path from "path";
import { loadConfig } from "./server/config.js";
import { createApp, attachStaticFrontend } from "./server/app.js";

// Entry point: reads the environment, builds the Express app (src/server/app.ts) and starts it.

async function startServer() {
  try {
    const config = loadConfig();

    if (config.allowInsecureTls) {
      console.warn('[SECURITY] ALLOW_INSECURE_TLS=true : les certificats auto-signés sont acceptés pour les requêtes du proxy Jeedom/caméra uniquement.');
    }
    console.log(`[proxy] Réseaux privés ${config.proxyPolicy.blockPrivateNetworks ? 'BLOQUÉS (instance publique)' : 'autorisés (Jeedom local accessible)'}.`);
    if (config.push.ephemeralToken) {
      console.info('[push] No PUSH_SECRET env var set — generated ephemeral token (resets on restart).');
    }

    const { app, pushStore, pushEnabled, purgeStaleLegacyDevices } = createApp(config);
    console.log(pushEnabled
      ? '[push] Web Push enabled'
      : '[push] VAPID keys not set — Web Push disabled. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY env vars to enable.');
    console.log(`[push] ${pushStore.size} abonnement(s) chargé(s)`);
    console.log(`Starting server in ${config.isProd ? 'production' : 'development'} mode...`);

    if (!config.isProd) {
      // Vite middleware for development
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        configFile: path.join(process.cwd(), 'src', 'vite.config.ts'),
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      attachStaticFrontend(app, path.join(process.cwd(), 'dist'));
    }

    purgeStaleLegacyDevices();
    const purgeTimer = setInterval(purgeStaleLegacyDevices, 24 * 3600 * 1000);
    purgeTimer.unref();

    const server = app.listen(config.port, "0.0.0.0", () => {
      console.log(`Server running on http://0.0.0.0:${config.port}`);
    });

    // Graceful shutdown (docker stop sends SIGTERM)
    const shutdown = (signal: string) => {
      console.log(`${signal} reçu, arrêt du serveur...`);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

startServer();
