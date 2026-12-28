// Types of offline-build.mjs, for vite.config.ts: the type check does not cover
// Node scripts (see tsconfig.json)
import type { Plugin } from 'vite';

export function offlineBuild(): Plugin;
