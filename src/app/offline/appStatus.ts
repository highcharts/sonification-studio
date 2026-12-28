/*
    Store for the status of the app itself, as opposed to the user's project:
    it is not part of the app state in project files and localStorage sessions
    (see src/app/editor/store/store.ts).
*/

import { defineStore } from 'pinia';

export interface AppStatusState {
    // The app is stored in the browser, and opens without internet
    availableOffline: boolean;
    // The id of a build of the app that is ready to use instead of the open
    // one, if there is one
    updateBuildId: string | null;
    // The app is changing to that build, and it takes more than a moment
    isUpdating: boolean;
    // The other stores hold the user's whole session. They do not before the
    // editor has restored it, nor while another project is being opened.
    sessionReady: boolean;
    // The last attempt to save the session in the browser failed
    saveFailed: boolean;
}

export const useAppStatusStore = defineStore('appStatus', {
    state: (): AppStatusState => ({
        availableOffline: false,
        updateBuildId: null,
        isUpdating: false,
        sessionReady: false,
        saveFailed: false
    }),
    actions: {
        setAvailableOffline(available: boolean) {
            this.availableOffline = available;
        },
        setUpdateBuildId(buildId: string | null) {
            this.updateBuildId = buildId;
        },
        setUpdating(updating: boolean) {
            this.isUpdating = updating;
        },
        setSessionReady(ready: boolean) {
            this.sessionReady = ready;
        },
        setSaveFailed(failed: boolean) {
            this.saveFailed = failed;
        }
    }
});
