export const APP_PORT = 4173;
export const JEEDOM_PORT = 4002;

export interface ContextOptions {
    /** True when EasyDash runs in a secure context (HTTPS / localhost), false over plain HTTP on the LAN. */
    expectSecure: boolean;
    /** Jeedom URL as typed by the user on this device (local HTTP). */
    jeedomUrl: string;
}
