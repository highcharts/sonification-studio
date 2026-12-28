# Highcharts Sonification Studio

Edit data and create charts and sonifications. Developed by Highsoft, the company behind [Highcharts](https://www.highcharts.com). Designed in collaboration with [Georgia Institute of Technology](https://www.gatech.edu/). Read more and see it live at [sonification.highcharts.com](https://sonification.highcharts.com).

## License

This project is licensed under the open source BSD 3-Clause license, but makes use of the proprietary Highcharts library. A suitable [Highcharts license](https://highcharts.com) is required for all commercial use or distribution. This is important if you are making forks or installing the tool on your own servers. See [LICENSE.md](https://github.com/highcharts/sonification-studio/blob/master/LICENSE.md) for more information.

## Develop

Follow the below steps to get started developing on this project.

### Installation

The project requires Node.js 26 or newer (`engines` in `package.json`; `.nvmrc` holds `26`, so run `nvm use` if you use nvm). Clone this repository and install dependencies with `npm install`, or `npm ci` for a clean install of the exact versions in `package-lock.json`. Both also run the `prepare` script, which sets up the git pre-commit hook (with [husky](https://typicode.github.io/husky/)). The hook (`.husky/pre-commit`) runs the linter, the type check and the tests before each commit, and stops the commit if one of them fails.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the Vite dev server, with hot module replacement, at http://localhost:5173/ |
| `npm run build` | Runs the type check, then (if it passes) builds for production into `dist` |
| `npm run preview` | Serves the production build in `dist` at http://localhost:4173/ (run `npm run build` first). The browser stores the build for offline use, so after a new build the page shows the old one, with a notice that a new version is ready. To get rid of the stored build, unregister the service worker in the browser's developer tools |
| `npm test` | Runs the unit tests once with Vitest |
| `npm run lint` | Lints the project with ESLint; warnings fail it as well as errors |
| `npm run typecheck` | Type checks the TypeScript files and the Vue components with vue-tsc |
| `npm run release` | Release step: lints, tests, builds and copies the build into `docs/<version>`, unless it exists already (see [Publish](#publish)) |

### Build

If port 5173 is taken, the dev server takes the next free one and prints the URL. The app uses hash routing: the editor is at `#/app` and the tutorial at `#/tutorial`. In development, the editor always starts with the placeholder data, instead of restoring the previous session from localStorage as the production build does.

The production build is minified, without source maps, and uses relative asset URLs, so it can be served from any subdirectory.

We are using [Vite](https://vite.dev) (version 8) for the dev server and bundling, configured in `vite.config.ts`. The source is written in TypeScript (6.0), which Vite transpiles without type checking; [vue-tsc](https://github.com/vuejs/language-tools) does the type checking, configured in `tsconfig.json` (one project for the app, the tests and `vite.config.ts`). [Vue](https://vuejs.org) 3.5 is used as a front-end framework, with [Vue Router](https://router.vuejs.org) (version 5, with hash history, so the app works on GitHub Pages without server-side routing) and [Pinia](https://pinia.vuejs.org) for state. The components are single-file components with `<script lang="ts">` (the linter requires it, so the type check covers all of them) and Less styles (except Grid.vue). ESLint is used for linting, with plugins for TypeScript (typescript-eslint) and Vue (eslint-plugin-vue), configured in `eslint.config.js` (flat config). Static files that are copied to the build as-is (favicons, web manifest, `.nojekyll`) are in `/public`, and the HTML entry point is `/index.html`.

### Offline use and updates

The app is a progressive web app: the first visit stores all of it in the browser (about 3.5 MB), and after that it opens without internet and does not wait for a slow connection. Browsers that support it can also install it. What still needs internet is charts that are linked to a Google Sheet, and opening exported HTML files, which load Highcharts from jsDelivr.

- **The build**: `scripts/offline-build.mjs`, a Vite plugin, adds `sw.js` (the service worker, from `src/service-worker/service-worker.js`, with the list of files to store) and `version.json`. Both have the build's id, a hash of its contents, which is also in the page's `<meta name="build-id">`. The development server has no service worker.
- **Updates**: a new version installs in the background, and a notice (`src/app/offline/AppNotices.vue`) lets the user change to it. Otherwise it is used the next time the app is opened after all its tabs were closed. On GitHub Pages this does not lead from one release to the next, as each has its own address. `src/app/offline/appUpdates.ts` looks for new versions when the app opens, every hour, and when the connection is back. It requests `version.json` and `sw.js` with a new query string each time, to get past the CDN's cache (see [Release to production](#release-to-production)).
- **The page's address**: production has the page as `home.html`, and answers 404 for `/index.html`, so the service worker only requests the page as `./`.
- **Other hosts**: nothing in `index.html` may load from another host, as the page would wait for it on an unstable connection (a test checks this). So the Roboto font is bundled (`src/app/fonts`), and `src/app/public/consent.ts` loads the cookie consent (Cookiebot) once the app has started, and Google Tag Manager only after consent to statistics.
- **Saving**: the session is saved in localStorage 2 seconds after a change, or when the page is hidden or closed before that. If saving fails (e.g. the data is too large for localStorage), a notice asks the user to save the project to a file. All tabs save to the same place, so a page that is reloaded shows the session that was saved last. Changing to a new version saves the tab's own session first.

### Publish

To build and publish to GitHub Pages, ensure app version is correct in `package.json`, set the Grid Key in `VITE_GRID_KEY` (see the data grid under [Notable dependencies](#notable-dependencies); without it, the grid logs an error on GitHub Pages), run `npm run release`, commit, and push. Commit message should be `Release vX.X.X.`. After pushing, add a new release on GitHub, with a tag corresponding to the release version (`vX.X.X`), and name corresponding to the version number (`X.X.X`).

`npm run release` runs `scripts/publish.mjs`, which runs the linter and the tests, builds the app (`npm run build`), copies the contents of `dist` to `docs/<version>`, copies the studies to `docs/<version>/studies`, and copies the project landing page from `src/project_lander` to `docs`. It stops if any step fails. `<version>` is the current version in `package.json`, so only run it as a manual release step, after bumping the version. If `docs/<version>` exists already, it refuses to run, before the linter and the build. To replace a published version on purpose, run `npm run release -- --force` (the `--` passes `--force` to the script, not to npm).

The release script is `npm run release`, not `npm publish`: the app is not an npm package, and `"private": true` in `package.json` makes npm refuse to publish it to the npm registry.

If publishing on platforms other than GitHub, remove the `.nojekyll` files.

The contents of the `docs` directory are automatically served on the [GitHub Pages site](https://highcharts.github.io/sonification-studio/). The app releases are versioned in `docs` in order to allow for user testing different versions, and avoiding confusion around which version is being tested.

#### Release to production

[sonification.highcharts.com](https://sonification.highcharts.com) is not updated by the push: it has its own hosting (S3 behind Cloudflare), with the contents of `docs/<version>` at the root, and the page `index.html` stored as **`home.html`**. Cloudflare serves its own copies of the files for days, whatever the browser asks for, and also of 404 responses. So, for each release:

1. Upload the contents of `docs/<version>` in this order:
   1. `assets` and the other files, except the three below
   2. `index.html`, **as `home.html`**
   3. `sw.js` and `version.json`, which tell browsers that there is a new version

   Do not delete the files of the release before it: pages that are still open use them.
2. **Purge the Cloudflare cache for `sonification.highcharts.com`.** Without this, new visitors get the old version until Cloudflare's copy expires. Browsers that have the app stored normally find the new version either way, but not if the version they have fails to start. So the purge is essential when replacing a broken release.
3. Check that it worked: these must show the same build id. If the first shows an old one, or none, check that `home.html` was replaced, and purge again.

   ```bash
   curl -s https://sonification.highcharts.com/ | grep build-id
   ```

   ```bash
   curl -s "https://sonification.highcharts.com/version.json?fresh=$(date +%s)"
   ```

4. Open the site in a private window, accept statistics cookies, and check that the browser then requests `googletagmanager.com`, and not before.

A Cloudflare cache rule that bypasses the cache for `/`, `/home.html`, `/sw.js`, `/version.json` and `/manifest.webmanifest` would make step 2 unnecessary, as the names of the other files change with their contents (apart from the icons).

#### Removing offline use

Deleting `sw.js` does not remove the app from browsers that have stored it. To take offline use out, change `offlineBuild()` in `vite.config.ts` to `offlineBuild({ remove: true })`, and publish a new version as usual. Its `sw.js` deletes what is stored, and then itself (`src/service-worker/remove-service-worker.js`). In step 3 above, the page then shows `none` instead of an id. Also take the section on offline use out of the tutorial (`src/app/home/TutorialProjects.vue`). Keep the option for later versions too: browsers get the file the next time the app is opened with internet, which can be months later. On GitHub Pages, where each version has its own address, publish the same version again instead, with `npm run release -- --force`.

### Tests

[Vitest](https://vitest.dev) is used as the test framework, with [Vue Test Utils](https://test-utils.vuejs.org) for component tests, in a jsdom environment (configured under `test` in `vite.config.ts`). The tests can be found under `/test` (`*.test.ts`, and `*.test.mjs` for the Node scripts), and `/test/fixtures` holds a project file and a localStorage session saved with version 1.1.1, to test that they still load.

Tests are run automatically before each commit.

### Studies

Studies are stored under `/src/app/studies`, and are copied to `/docs/<version>/studies` with their original directory structure upon publishing. They are standalone pages with their own Highcharts bundles: they are not part of the Vite build, and the linter skips them.

These studies are used for publishing demos around research efforts from Highcharts related to sonification.

### Source files

Source files are found under `/src/app`, with `/src/app/public/app.ts` as the entry point (it sets up the router, the Pinia stores and the app-wide `$chartBridge` and `$announcer`), `/src/app/editor` containing components for the editor itself, and `/src/app/home` containing components for the landing page. `/src/app/offline` and `/src/service-worker` are for [offline use and updates](#offline-use-and-updates). `/src/app/editor/core` contains the program logic and utilities, and `/src/app/editor/store` contains the Pinia stores (`modules/`, one per area, with default parameters) and the app state module (`store.ts`), which gathers the state of all stores for localStorage sessions and project files, and restores it. `/src/env.d.ts` declares the app's global types (the `$chartBridge` and `$announcer` component properties, the route `meta` and the `VITE_` environment variables). `/src/project_lander` is the landing page at the root of the GitHub Pages site, which points visitors to the versioned subdirectories.

### Notable dependencies

The charts are rendered with [Highcharts](https://www.highcharts.com) (version 13), with its sonification and accessibility modules among others (loaded in `src/app/editor/core/highchartsSetup.ts`, with the app's plugins: see the comments in `src/app/editor/core/utils/chartUtils.ts`), through [highcharts-vue](https://github.com/highcharts/highcharts-vue) (version 2) in `src/app/editor/components/Preview.vue`. The app's font is [Roboto](https://fonts.google.com/specimen/Roboto), from the [Fontsource](https://fontsource.org) package `@fontsource-variable/roboto` (`src/app/fonts/roboto.css`). Series names (CSV headers) and point names are given to Highcharts escaped, so the chart shows them as text, not as HTML. Exported HTML files load Highcharts from the highcharts npm package on [jsDelivr](https://www.jsdelivr.com), not from code.highcharts.com, which refuses requests without a Referer, as from a file opened from disk.

The project has a dependency on the open source JavaScript library [mathJS](https://mathjs.org) (version 15). Its expression parser (`evaluate`) is used for the "Fill column from equation" tool under "Grid tools" on the data page.

Project files are compressed with [lz-string](https://github.com/pieroxy/lz-string) (`src/app/editor/core/utils/projectFileHandling.ts`). They leave out the Google API key, which only the localStorage session keeps, so a shared project file does not share the key.

The data grid is [Highcharts Grid Pro](https://www.highcharts.com/products/grid/) (version 3; `src/app/editor/components/Grid.vue`, with its options and data handling in `src/app/editor/core/utils/gridData.ts`, and additions to Grid Pro in `src/app/editor/core/gridProSetup.ts`: an edit renderer that lets a cleared number cell stay empty, keyboard navigation with Page Up and Down, Home and End, and Ctrl+Home and End, names for the cell editor's input, and a workaround for Grid Pro 3.2.0 numbering the rows by their position on screen in `aria-rowindex` after a scroll, to remove once Grid Pro is fixed). Grid Pro 3 checks for a [Grid Key](https://www.highcharts.com/docs/grid/grid-key) on pages outside highcharts.com: without one it logs a warning on localhost and an error elsewhere, for example on the GitHub Pages site. No key is committed to this repository. To build with one, set it in the `VITE_GRID_KEY` environment variable, either for one command (`VITE_GRID_KEY=... npm run build`, or the same with `npm run release`) or in a `.env.local` file in the project root (`VITE_GRID_KEY=...`), which git ignores. Vite reads it at build time and puts it in the bundle.
