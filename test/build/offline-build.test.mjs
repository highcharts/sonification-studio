// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { addOfflineFiles, buildIdPlaceholder } from '../../scripts/offline-build.mjs';

// Tests of Node scripts are JavaScript, like the scripts, as the type check
// does not cover Node (see tsconfig.json)
const readSource = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('The offline build plugin', () => {
    let dir;
    const write = (file, contents) => writeFileSync(join(dir, file), contents);
    const read = (file) => readFileSync(join(dir, file), 'utf8');
    const getWorkerBuild = () => new Function(
        read('sw.js').split('/*')[0] + 'return BUILD;'
    )();

    const writeBuild = () => {
        write('index.html', `<meta name="build-id" content="${buildIdPlaceholder}"><script src="./assets/index-1.js">`);
        write('.nojekyll', '');
        write('favicon.ico', 'icon');
        write('manifest.webmanifest', '{}');
        write('assets/index-1.js', 'code');
        write('assets/a-2.png', 'image');
    };

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'offline-build-'));
        mkdirSync(join(dir, 'assets'));
        writeBuild();
    });

    afterEach(() => {
        rmSync(dir, { recursive: true });
    });

    test('Gives the page, the worker and version.json the same build id', () => {
        const id = addOfflineFiles(dir);
        expect(id).toMatch(/^[0-9a-f]{16}$/);
        expect(read('index.html')).toContain(`<meta name="build-id" content="${id}">`);
        expect(getWorkerBuild().id).toBe(id);
        const { version } = JSON.parse(readSource('package.json'));
        expect(JSON.parse(read('version.json'))).toEqual({ version, buildId: id });
    });

    test('Lists the files to store, without index.html, which production does not serve', () => {
        addOfflineFiles(dir);
        expect(getWorkerBuild().files).toEqual(['assets/a-2.png', 'assets/index-1.js', 'favicon.ico']);
    });

    test('Only changes the id when the build changes', () => {
        const id = addOfflineFiles(dir);
        writeBuild();
        expect(addOfflineFiles(dir)).toBe(id);

        // A file that keeps its name
        writeBuild();
        write('favicon.ico', 'new icon');
        const newIconId = addOfflineFiles(dir);
        expect(newIconId).not.toBe(id);

        writeBuild();
        write('index.html', read('index.html') + '<p>');
        expect(addOfflineFiles(dir)).not.toBe(id);
    });

    test('Changes the id when only the worker changes', () => {
        // Its build is the same: the id has to come from the worker's source
        const id = addOfflineFiles(dir);
        writeBuild();
        expect(addOfflineFiles(dir, { remove: true })).not.toBe(id);
    });

    test('Can remove offline use instead', () => {
        const id = addOfflineFiles(dir, { remove: true });
        expect(read('sw.js')).toBe(readSource('src/service-worker/remove-service-worker.js'));
        // The app finds the new build, but does not store it
        expect(JSON.parse(read('version.json')).buildId).toBe(id);
        expect(read('index.html')).toContain('<meta name="build-id" content="none">');
    });

    test('Stops the build if the page has no place for the id', () => {
        write('index.html', '<p>');
        expect(() => addOfflineFiles(dir)).toThrow('build-id');
    });
});

describe('index.html', () => {
    const indexHtml = readSource('index.html');

    test('Has a place for the build id', () => {
        expect(indexHtml.split(`<meta name="build-id" content="${buildIdPlaceholder}">`)).toHaveLength(2);
    });

    test('Loads nothing from other hosts, which the page would wait for', () => {
        expect(indexHtml).not.toMatch(/(src|href)="?(https?:)?\/\//);
        expect(indexHtml).not.toMatch(/https?:/);
    });
});

describe('The Roboto font faces', () => {
    // The file and unicode range of each font face
    const getFontFaces = (css) => css.split('@font-face').slice(1).map((face) => [
        /files\/([\w-]+\.woff2)/.exec(face)[1],
        /unicode-range: ([^;]+);/.exec(face)[1]
    ]);

    test('Are those of the font package', () => {
        const fontFaces = getFontFaces(readSource('src/app/fonts/roboto.css'));
        expect(fontFaces.length).toBeGreaterThan(5);
        expect(fontFaces).toEqual(getFontFaces(readSource('node_modules/@fontsource-variable/roboto/wght.css')));
    });
});
