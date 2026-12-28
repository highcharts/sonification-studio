<template>
    <div>
        <p>Under the Project menu you can manage your Sonification Studio project.</p>
        <img
            alt="Project button clicked, and project option list expanded."
            loading="lazy"
            :src="project"
        >
        <ul>
            <li><strong>New Project</strong> will reset the data, the visual, and the audio settings to default. This will allow you to start over on a new project.</li>
            <li><strong>Open Project</strong> will allow you to load a saved project, or a Highcharts Sonification Studio project sent to you by someone else.</li>
            <li><strong>Save Project As</strong> will allow you to download a project file to open later, or share with someone else.</li>
        </ul>
        <p class="xmargin">
            Note that current data and all settings are by default saved in your browser, unless you have disabled local storage in your browser settings, or you clear your browser data.
        </p>
        <h3>Use the studio offline</h3>
        <p>
            After your first visit, the studio also works without an internet connection. The footer of the app says "Available offline" once it is ready. Open it at the same address as usual, or install it from your browser's menu, if your browser supports it, to open it like any other app.
        </p>
        <p>
            You only need an internet connection for charts that are linked to a Google Sheet, as they load the data each time you open the studio, and to open HTML files that you have exported.
        </p>
    </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import project from './tutorialImages/project.png';

export default defineComponent({
    data() {
        return { project };
    }
});

</script>

<style lang="less" scoped>
    .xmargin {
        margin-top: 30px;
    }
</style>
