/*
    Vite plugin that makes the build work offline. When the build is written,
    it adds:

    - sw.js: the service worker (src/service-worker/service-worker.js) with
      the build's id and the files to store;
    - version.json: the build's id, which the app compares with its own to
      find new versions;
    - the build's id in index.html's <meta name="build-id">.

    The id is a hash of the build's contents, so it only changes when the build
    does.

    With { remove: true }, the build instead takes offline use out of the
    browsers that have it: sw.js is the worker that removes the installed one
    (src/service-worker/remove-service-worker.js), and the page has no id, so
    the app does not install a worker again.
*/

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const readWorker = (name) => readFileSync(new URL(`../src/service-worker/${name}`, import.meta.url), 'utf8');
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const buildIdPlaceholder = '__BUILD_ID__';

// Not stored for offline use: the page is stored under the app's directory
// instead of its file name, and the browser only reads the web manifest
// itself, when the app is installed
const notStored = ['index.html', 'manifest.webmanifest', 'sw.js', 'version.json'];

function getFiles(dir) {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
        .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .sort();
}

/**
 * Add the offline files to the build in the given directory, or those that
 * remove offline use. Returns the build's id.
 */
export function addOfflineFiles(dir, { remove = false } = {}) {
    const page = readFileSync(join(dir, 'index.html'), 'utf8');
    if (page.split(buildIdPlaceholder).length !== 2) {
        throw new Error(`index.html must have ${buildIdPlaceholder} once, in <meta name="build-id">.`);
    }

    const worker = readWorker(remove ? 'remove-service-worker.js' : 'service-worker.js');
    const files = getFiles(dir).filter((file) => !notStored.includes(file));

    const hash = createHash('sha256').update(version).update(page).update(worker);
    for (const file of files) {
        const contents = readFileSync(join(dir, file));
        hash.update(`\n${file} ${contents.length}\n`).update(contents);
    }
    const id = hash.digest('hex').slice(0, 16);

    writeFileSync(join(dir, 'index.html'), page.replace(buildIdPlaceholder, remove ? 'none' : id));
    writeFileSync(join(dir, 'sw.js'), remove ? worker :
        `const BUILD = ${JSON.stringify({ id, files }, null, 4)};\n\n${worker}`);
    writeFileSync(join(dir, 'version.json'), JSON.stringify({ version, buildId: id }) + '\n');
    return id;
}

export function offlineBuild(options) {
    let outDir;
    return {
        name: 'offline-build',
        apply: 'build',
        configResolved(config) {
            outDir = resolve(config.root, config.build.outDir);
        },
        writeBundle: {
            order: 'post',
            sequential: true,
            handler() {
                addOfflineFiles(outDir, options);
            }
        }
    };
}
