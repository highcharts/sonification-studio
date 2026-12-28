/*
    App state: the state of all stores together, as saved to project files
    and localStorage sessions, and restored from them.
 */

import type { Pinia } from 'pinia';
import { useChartParametersStore, type ChartParametersState } from './modules/chartParameters';
import { useSeriesParametersStore, type SeriesParametersState } from './modules/seriesParameters';
import { useDataStore, type DataRestoreState, type DataState } from './modules/data';
import { useGlobalSonifyParametersStore, type GlobalSonifyParametersState } from './modules/globalSonifyParameters';
import { useViewStore, type ViewState } from './modules/view';
import { useAppStatusStore } from '../../offline/appStatus';

// State of all stores, keyed by the names of the former Vuex modules. This is
// the serialized format of project files and localStorage sessions: keep the
// keys and their order.
export interface AppState {
    chartParametersStore: ChartParametersState;
    seriesParametersStore: SeriesParametersState;
    dataStore: DataState;
    globalSonifyParametersStore: GlobalSonifyParametersState;
    viewStore: ViewState;
}

// Bump this when making breaking changes to the store API. This will invalidate the
// localStorage cache, and clear old revisions. Will also give user a warning if they
// try to load project files with storage revision older than this.
export const storageRevision = 4;

// Key for localStorage cache
export const storageKey = 'highcharts.sonification.studio.appstate';

// Debounce for saving the app state to localStorage
const persistDelayMs = 2000;

/**
 * Get the state of all stores. The store states are returned as is (not
 * copied), serialize them right away.
 */
export function getAppState(pinia?: Pinia): AppState {
    return {
        chartParametersStore: useChartParametersStore(pinia).$state,
        seriesParametersStore: useSeriesParametersStore(pinia).$state,
        dataStore: useDataStore(pinia).$state,
        globalSonifyParametersStore: useGlobalSonifyParametersStore(pinia).$state,
        viewStore: useViewStore(pinia).$state
    };
}

// A state to restore: a localStorage session's, or a project file's, which has
// no Google API key
export type RestoreAppState = Partial<Omit<AppState, 'dataStore'>> & {
    dataStore?: DataRestoreState;
};

/**
 * Restore state of stores to match a new state, for loading project files or
 * restoring localStorage sessions. If a new state is not provided, the state is
 * restored to the default state (New Project), except for the Google API key.
 * The view store is not restored.
 */
export function restoreAppState(newState?: RestoreAppState, pinia?: Pinia): void {
    useChartParametersStore(pinia).restoreStoreState(newState?.chartParametersStore);
    useGlobalSonifyParametersStore(pinia).restoreStoreState(newState?.globalSonifyParametersStore);
    useDataStore(pinia).restoreStoreState(newState?.dataStore);
    useSeriesParametersStore(pinia).restoreStoreState(newState?.seriesParametersStore);
}

export interface LocalStoragePersistence {
    /**
     * Save the session now, if the page has one. Also when all changes are
     * saved: another tab can have saved its own session since then. Returns
     * false if saving fails.
     */
    saveSession(): boolean;
    /**
     * Call this when the user has left the editor: saves the last changes.
     * From then on the session is the one that is saved, as another tab can
     * save a newer one. If saving fails, it is still the one in the stores.
     */
    closeSession(): void;
    /** Stop saving, and drop a pending save */
    stop(): void;
}

/**
 * Save the app state to localStorage after actions on the chart parameters,
 * series parameters, data and global sonification parameters stores (not the
 * view store), once no such action has run for 2 seconds, or when the page is
 * hidden or closed before that. Only saves while the app status store's
 * sessionReady is set, and sets its saveFailed.
 */
export function startLocalStoragePersistence(pinia: Pinia): LocalStoragePersistence {
    let persistTimer: ReturnType<typeof setTimeout> | undefined;
    let hasUnsavedChanges = false;
    const appStatus = useAppStatusStore(pinia);

    const saveSession = (): boolean => {
        // Without the editor, the stores hold the default state, and while a
        // project is being opened, parts of two projects. Saving that would
        // replace the session that is saved.
        if (!appStatus.sessionReady) {
            return true;
        }
        let isSaved = false;
        clearTimeout(persistTimer);
        try {
            const stateJSON = JSON.stringify(getAppState(pinia));
            window.localStorage.setItem(storageKey + '-' + storageRevision, stateJSON);
            isSaved = true;
        } catch (e) {
            console.error('Error attempting to store app state:', e);
        }
        hasUnsavedChanges = !isSaved;
        appStatus.setSaveFailed(!isSaved);
        return isSaved;
    };

    const saveUnsaved = () => {
        if (hasUnsavedChanges) {
            saveSession();
        }
    };

    const schedulePersist = () => {
        hasUnsavedChanges = true;
        clearTimeout(persistTimer);
        persistTimer = setTimeout(saveUnsaved, persistDelayMs);
    };

    const onVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
            saveUnsaved();
        }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', saveUnsaved);

    // Detached: the subscriptions outlive the component or scope they are
    // created in.
    const unsubscribers = [
        useChartParametersStore(pinia).$onAction(({ after }) => after(schedulePersist), true),
        useSeriesParametersStore(pinia).$onAction(({ after }) => after(schedulePersist), true),
        useDataStore(pinia).$onAction(({ after }) => after(schedulePersist), true),
        useGlobalSonifyParametersStore(pinia).$onAction(({ after }) => after(schedulePersist), true)
    ];

    return {
        saveSession,
        closeSession() {
            if (!hasUnsavedChanges || saveSession()) {
                appStatus.setSessionReady(false);
            }
        },
        stop() {
            unsubscribers.forEach(unsubscribe => unsubscribe());
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('pagehide', saveUnsaved);
            clearTimeout(persistTimer);
        }
    };
}
