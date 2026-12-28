<!--
    Editor component is the root container for the editor. See src/app/public/app.ts for usage.
-->
<template>
    <div class="editor-container">
        <EditorHeader @skip-to-content="onSkipToContent" />
        <MainContentView
            id="mainContentView"
            ref="mainContentView"
        />
        <EditorFooter />
        <div ref="announcePolite" />
        <div ref="announceAssertive" />
    </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { mapStores } from 'pinia';
import Header from './components/Header.vue';
import MainContentView from './components/MainContentView.vue';
import Footer from './components/Footer.vue';
import { getAppState, restoreAppState, storageKey, storageRevision } from './store/store';
import { useDataStore } from './store/modules/data';
import { useViewStore } from './store/modules/view';
import { useAppStatusStore } from '../offline/appStatus';

export default defineComponent({
    components: {
        // Registered under other names, as <header> and <footer> are HTML elements
        EditorHeader: Header,
        MainContentView,
        EditorFooter: Footer,
    },
    data() {
        return {
            // The session to open the editor with, as JSON
            sessionJSON: null as string | null
        };
    },
    computed: {
        ...mapStores(useDataStore, useViewStore, useAppStatusStore),
    },
    created() {
        // Back in the editor from another page of the app, and the session
        // could not be saved: only the stores have it. Get it from them now,
        // as the grid resets the data when it is mounted.
        this.sessionJSON = this.appStatusStore.sessionReady ?
            JSON.stringify(getAppState(this.$pinia)) :
            this.getSavedSession();
        this.appStatusStore.setSessionReady(false);
    },
    mounted() {
        this.$announcer.init(
            this.$refs.announcePolite as HTMLElement,
            this.$refs.announceAssertive as HTMLElement
        );
        document.title = 'Editor | Highcharts Sonification Studio';
        this.initStore();
    },
    methods: {
        getSavedSession(): string | null {
            try {
                this.clearOldStorageRevisions();
                return window.localStorage.getItem(storageKey + '-' + storageRevision);
            } catch (e) {
                // The user can block it in the browser's settings
                console.error('Could not read what is saved in the browser:', e);
                return null;
            }
        },

        initStore() {
            const stateJSON = this.sessionJSON;
            this.sessionJSON = null;
            const isDev = import.meta.env.DEV;

            if (isDev) {
                console.log('Development mode: Skipped loading local storage app state.');
            }

            try {
                if (!isDev && stateJSON) {
                    const restoredState = JSON.parse(stateJSON);
                    restoreAppState(restoredState, this.$pinia);
                } else {
                    // Also sets the CSV of the placeholder rows
                    this.dataStore.setToPlaceholderData();
                    this.$nextTick(() => {
                        this.viewStore.triggerDataReactivity();
                    });
                }
            } finally {
                // Also if what is saved cannot be read: the user's next
                // changes are to be saved
                this.appStatusStore.setSessionReady(true);
            }
        },

        clearOldStorageRevisions() {
            let i = storageRevision;
            while (i--) {
                window.localStorage.removeItem(storageKey + '-' + i);
            }
        },

        onSkipToContent() {
            (this.$refs.mainContentView as { skipToContent: () => void }).skipToContent();
        },
    },
});
</script>

<style lang="less" scoped>
@import 'colors';

.editor-container {
    width: 100%;
    min-width: 850px;
    height: 100%;
    min-height: 750px;
    max-height: 100%;
    margin: 0 auto;
    background-color: @app-bg-color;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
}

#mainContentView {
    flex: 1;
    margin-top: 4px;
    overflow-y: auto;
    /* Hack for not cutting off helptexts in the x-dimension, even if they overflow */
    padding-left: 110px;
    margin-left: -100px;
}
</style>
