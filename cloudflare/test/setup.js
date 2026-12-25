import {webcrypto} from 'node:crypto';

// Cloudflare always has this, but Node 18 doesn't
globalThis.crypto ??= webcrypto;
