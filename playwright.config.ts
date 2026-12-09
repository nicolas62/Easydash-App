import { defineConfig, devices } from '@playwright/test';
import { APP_PORT, JEEDOM_PORT, type ContextOptions } from './e2e/constants';

// End-to-end tests of the production build (run `npm run build` first).
// PW_CHANNEL=msedge (or chrome) uses an installed browser instead of the bundled Chromium.
const channel = process.env.PW_CHANNEL;

export default defineConfig<ContextOptions>({
    testDir: 'e2e',
    // The fake Jeedom keeps one shared journal of calls: run the tests one at a time
    workers: 1,
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    timeout: 30_000,
    reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
    use: {
        trace: 'retain-on-failure',
        ...(channel ? { channel } : {}),
    },
    webServer: [
        {
            command: 'node e2e/fake-jeedom.mjs',
            url: `http://127.0.0.1:${JEEDOM_PORT}/calls`,
            env: { FAKE_JEEDOM_PORT: String(JEEDOM_PORT) },
            reuseExistingServer: !process.env.CI,
        },
        {
            // The real EasyDash server, serving the production build
            command: 'node dist-server/server.js',
            url: `http://127.0.0.1:${APP_PORT}/health`,
            env: { NODE_ENV: 'production', PORT: String(APP_PORT) },
            reuseExistingServer: !process.env.CI,
        },
    ],
    projects: [
        {
            // localhost is a secure context: Web Crypto, service worker, randomUUID available
            name: 'secure-context',
            use: {
                ...devices['Desktop Chrome'],
                baseURL: `http://localhost:${APP_PORT}`,
                expectSecure: true,
                jeedomUrl: `http://localhost:${JEEDOM_PORT}`,
            },
        },
        {
            // A host name over plain HTTP is NOT a secure context, exactly like opening
            // http://192.168.1.50:3000 on the LAN: no Web Crypto, no service worker, no randomUUID.
            name: 'http-lan',
            use: {
                ...devices['Desktop Chrome'],
                baseURL: `http://easydash.test:${APP_PORT}`,
                expectSecure: false,
                jeedomUrl: `http://jeedom.test:${JEEDOM_PORT}`,
                launchOptions: {
                    args: ['--host-resolver-rules=MAP *.test 127.0.0.1', '--disable-features=HttpsUpgrades'],
                },
            },
        },
    ],
});
