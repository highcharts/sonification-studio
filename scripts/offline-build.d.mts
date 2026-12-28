// Types of offline-build.mjs, for vite.config.ts: the type check does not cover
// Node scripts (see tsconfig.json)
import type { Plugin } from 'vite';

export interface OfflineBuildOptions {
    // Take offline use out of the browsers that have it
    remove?: boolean;
}

export function offlineBuild(options?: OfflineBuildOptions): Plugin;
