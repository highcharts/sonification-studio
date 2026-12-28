<!--
    Notices about the app itself, at the bottom of the window: that a new
    version is ready, or that the user's work is not being saved.

    Emits:
        - update: The user chose to change to the new version.
-->
<template>
    <section
        class="app-notices"
        aria-label="App notices"
    >
        <div
            v-show="saveFailedText"
            class="app-notice save-failed"
        >
            <!-- Always in the page, so that screen readers announce the text when it is added -->
            <p role="alert">
                {{ saveFailedText }}
            </p>
            <SEButton @click="saveFailedDismissed = true">
                Dismiss
            </SEButton>
        </div>
        <div
            v-show="updateText"
            class="app-notice update-ready"
        >
            <p role="status">
                {{ updateText }}
            </p>
            <SEButton
                dark
                @click="$emit('update')"
            >
                Update now
            </SEButton>
            <SEButton @click="updateDismissed = true">
                Later
            </SEButton>
        </div>
    </section>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { mapStores } from 'pinia';
import SEButton from '../editor/components/basic/SEButton.vue';
import { useAppStatusStore } from './appStatus';

export default defineComponent({
    components: {
        SEButton
    },
    emits: ['update'],
    data() {
        return {
            saveFailedDismissed: false,
            updateDismissed: false
        };
    },
    computed: {
        ...mapStores(useAppStatusStore),
        saveFailedText(): string {
            return this.appStatusStore.saveFailed && !this.saveFailedDismissed ?
                'Your latest changes are not saved in this browser. To keep them, save your project to a file with Save Project As in the Project menu.' :
                '';
        },
        updateText(): string {
            if (!this.appStatusStore.updateReady || this.updateDismissed) {
                return '';
            }
            return this.appStatusStore.saveFailed ?
                'A new version of the app is ready. Save your project to a file before you update.' :
                'A new version of the app is ready. Updating reloads the page and keeps your work.';
        }
    },
    watch: {
        // Show the notice again if saving works, and then fails again
        'appStatusStore.saveFailed'(failed: boolean) {
            if (failed) {
                this.saveFailedDismissed = false;
            }
        }
    }
});
</script>

<style lang="less">
    /* Scroll what gets the focus to above the notices */
    html:has(.app-notice:not([style*="display: none"])) {
        scroll-padding-bottom: 120px;
    }
</style>

<style lang="less" scoped>
    @import "../editor/colors";

    .app-notices {
        position: fixed;
        z-index: 900;
        bottom: 0;
        left: 0;
        right: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        pointer-events: none;
    }

    .app-notice {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        max-width: 60rem;
        margin: 0 10px 10px;
        padding: 8px 12px;
        box-sizing: border-box;
        background-color: @white;
        color: @dark-gray-4;
        border: 1px solid @dark-blue-5;
        border-radius: 8px;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
        font-size: 0.9rem;
        pointer-events: auto;

        p {
            flex: 1 1 15rem;
            margin: 5px;
        }
    }

    .save-failed {
        background-color: @red-9;
    }
</style>
