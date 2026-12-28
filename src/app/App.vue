<template>
    <div class="app-container">
        <router-view />
        <div id="routeAnnouncer" />
        <AppNotices @update="$emit('update')" />
    </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import AppNotices from './offline/AppNotices.vue';

export default defineComponent({
    components: {
        AppNotices
    },
    emits: ['update']
});
</script>

<style lang="less" scoped>
    .app-container {
        width: 100%;
        height: 100%;
    }

    /* As wide as the editor, which can be wider than the window: the notices
       only stay in view within this element */
    .app-container:has(> .editor-container) {
        min-width: min-content;
    }
</style>