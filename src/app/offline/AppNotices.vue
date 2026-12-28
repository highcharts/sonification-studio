<!--
    Notices about the app itself, at the bottom of the window: that a new
    version is ready, or that the user's work is not being saved. Place it last
    in the page: it takes up space there while it has notices, so that the end
    of the page can be scrolled clear of them.

    Emits:
        - update: The user chose to change to the new version.
-->
<template>
    <section
        ref="notices"
        class="app-notices"
        :aria-label="saveFailedText || updateText ? 'App notices' : void 0"
        @focusin="onFocusIn"
    >
        <!--
            The elements with the texts are always there, and never hidden:
            screen readers announce a text that is added to them, but may not
            announce it when it appears together with them.
        -->
        <div
            ref="saveFailed"
            class="app-notice save-failed"
            :class="{ shown: saveFailedText }"
        >
            <p role="alert">
                {{ saveFailedText }}
            </p>
            <SEButton
                v-if="saveFailedText"
                @click="saveFailedDismissed = true"
            >
                Dismiss
            </SEButton>
        </div>
        <div
            ref="update"
            class="app-notice update-ready"
            :class="{ shown: updateText }"
        >
            <p role="status">
                {{ updateText }}
            </p>
            <SEButton
                v-if="hasUpdateButtons"
                dark
                @click="$emit('update')"
            >
                Update now
            </SEButton>
            <SEButton
                v-if="hasUpdateButtons"
                @click="dismissedBuildId = appStatusStore.updateBuildId"
            >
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
            dismissedBuildId: null as string | null,
            // Where the focus was before it moved to the notices
            focusedBefore: null as HTMLElement | null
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
            const { updateBuildId, isUpdating, saveFailed } = this.appStatusStore;
            if (isUpdating) {
                return 'Updating the app. The page reloads by itself, in less than a minute.';
            }
            if (!updateBuildId || updateBuildId === this.dismissedBuildId) {
                return '';
            }
            return saveFailed ?
                'A new version of the app is ready. Save your project to a file before you update.' :
                'A new version of the app is ready. Updating reloads the page and keeps your work.';
        },
        hasUpdateButtons(): boolean {
            return !!this.updateText && !this.appStatusStore.isUpdating;
        }
    },
    watch: {
        // Show the notice again if saving works, and then fails again
        'appStatusStore.saveFailed'(failed: boolean) {
            if (failed) {
                this.saveFailedDismissed = false;
            }
        },
        // Called before the buttons are removed from the page
        saveFailedText(text: string) {
            if (!text) {
                this.moveFocusFrom(this.$refs.saveFailed as HTMLElement);
            }
        },
        hasUpdateButtons(hasButtons: boolean) {
            if (!hasButtons) {
                this.moveFocusFrom(this.$refs.update as HTMLElement);
            }
        }
    },
    methods: {
        onFocusIn(e: FocusEvent) {
            const from = e.relatedTarget as HTMLElement | null;
            if (!from || !(this.$refs.notices as HTMLElement).contains(from)) {
                this.focusedBefore = from;
            }
        },
        // The browser would move the focus from a removed button to the top of
        // the page. Move it to the other notice, or back to where it was.
        moveFocusFrom(notice: HTMLElement) {
            if (!notice.contains(document.activeElement)) {
                return;
            }
            this.$nextTick(() => {
                const { focusedBefore } = this;
                const button = (this.$refs.notices as HTMLElement).querySelector('button');
                for (const target of [button, focusedBefore, document.getElementById('initialFocusElement')]) {
                    // The user may be reading, far from where the focus was
                    target?.focus({ preventScroll: target !== button });
                    // An element that is hidden or gone does not get the focus
                    if (target && document.activeElement === target) {
                        break;
                    }
                }
                // Still the same if the focus is now on the other notice
                this.focusedBefore = focusedBefore;
            });
        }
    }
});
</script>

<style lang="less">
    /* Scroll what gets the focus to above the notices */
    html:has(.app-notice.shown) {
        scroll-padding-bottom: ~"min(50vh, 200px)";
    }
</style>

<style lang="less" scoped>
    @import "../editor/colors";

    .app-notices {
        position: sticky;
        z-index: 900;
        bottom: 0;
        left: 0;
        // The window's, also when the page is wider
        width: 100vw;
        max-width: 100%;
        max-height: 50vh;
        overflow: auto;
        display: flex;
        flex-direction: column;
        align-items: center;
        pointer-events: none;
    }

    // No space for a notice without text
    .app-notice p {
        margin: 0;
    }

    .app-notice.shown {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        flex-shrink: 0;
        max-width: ~"min(60rem, calc(100% - 20px))";
        margin: 0 10px 10px;
        padding: 8px 12px;
        box-sizing: border-box;
        background-color: @white;
        color: @dark-gray-4;
        border: 1px solid @dark-blue-5;
        border-radius: 8px;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3);
        font-size: 0.9rem;
        pointer-events: auto;

        p {
            flex: 1 1 15rem;
            margin: 5px;
        }
    }

    .save-failed.shown {
        background-color: @red-9;
    }

    @media print {
        .app-notices {
            display: none;
        }
    }
</style>
