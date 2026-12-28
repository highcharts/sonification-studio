/*
    Store for the status of the app itself, as opposed to the user's project:
    it is not part of the app state in project files and localStorage sessions
    (see src/app/editor/store/store.ts).
*/

import { defineStore } from 'pinia';

export interface AppStatusState {
    // The app is stored in the browser, and opens without internet
    availableOffline: boolean;
    // Another version of the app than the open one is ready to use
    updateReady: boolean;
    // The last attempt to save the session in the browser failed
    saveFailed: boolean;
}

export const useAppStatusStore = defineStore('appStatus', {
    state: (): AppStatusState => ({
        availableOffline: false,
        updateReady: false,
        saveFailed: false
    }),
    actions: {
        setAvailableOffline(available: boolean) {
            this.availableOffline = available;
        },
        setUpdateReady(ready: boolean) {
            this.updateReady = ready;
        },
        setSaveFailed(failed: boolean) {
            this.saveFailed = failed;
        }
    }
});
