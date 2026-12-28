<template>
    <div class="project-container">
        <SEDropdownMenu
            button-text="Project"
            :button-icon="menuIcon"
            :options="menuOptions"
        />
    </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { mapStores } from 'pinia';
import SEDropdownMenu, { type SEDropdownMenuOption } from './basic/SEDropdownMenu.vue';
import type { Chart } from 'highcharts';
import Highcharts from '../core/highchartsSetup';
import { downloadProjectFile, restoreFromProjectFile } from '../core/utils/projectFileHandling';
import { restoreAppState } from '../store/store';
import { useSeriesParametersStore } from '../store/modules/seriesParameters';
import { useViewStore } from '../store/modules/view';
import { useAppStatusStore } from '../../offline/appStatus';
import projectIcon from '../assets/file-export-solid.svg';
import menuIcon from '../assets/bars-solid.svg';

export default defineComponent({
    components: {
        SEDropdownMenu
    },
    data() {
        return {
            menuIcon,
            projectIcon
        };
    },
    computed: {
        ...mapStores(useSeriesParametersStore, useViewStore, useAppStatusStore),
        menuOptions(): SEDropdownMenuOption[] {
            return [{
                label: 'New Project',
                icon: projectIcon,
                type: 'button',
                onclick: () => this.newProject()
            }, {
                label: 'Open Project',
                icon: projectIcon,
                type: 'fileupload',
                fileTypes: '.hssp',
                onload: (c: string) => this.importProject(c)
            }, {
                label: 'Save Project As',
                icon: projectIcon,
                type: 'button',
                onclick: () => this.dlProject()
            }];
        }
    },
    methods: {
        dlProject() {
            const projectName = this.$chartBridge.getChartTitleForExport();
            downloadProjectFile(projectName, this.$pinia);
        },
        cleanSlateAndRecreateChart(afterRecreate: () => void) {
            // Until the new project is loaded, the stores have parts of both
            this.appStatusStore.setSessionReady(false);
            this.seriesParametersStore.clearState();
            // Remove chart from DOM because chart.update does not remove series options
            // - even with one-to-one parameter set.
            this.viewStore.setLoadingChart(true);
            setTimeout(() => {
                this.viewStore.setShowChartComponent(false);
                this.$nextTick(() => {
                    // Add a slight delay before recreating the chart
                    setTimeout(() => {
                        this.viewStore.setShowChartComponent(true);
                        this.$nextTick(() => {
                            try {
                                // The chart bridge's Highcharts instance, which
                                // also renders the chart in <Preview>
                                const charts = Highcharts.charts;
                                this.$chartBridge.init(charts[charts.length - 1] as Chart);
                                afterRecreate();
                            } finally {
                                this.appStatusStore.setSessionReady(true);
                                setTimeout(() => this.viewStore.setLoadingChart(false), 1200);
                            }
                        });
                    }, 50);
                });
            }, 100);
        },
        importProject(fileContents: string) {
            if (fileContents) {
                this.cleanSlateAndRecreateChart(() => {
                    // After chart has been deleted and recreated, load in new options
                    try {
                        restoreFromProjectFile(fileContents, this.$pinia);
                        this.$announcer.announce('Project loaded.');
                    } catch (e) {
                        this.$announcer.announce('Error loading project.');
                        console.error('Error loading project:', e);
                    }
                });
            }
        },
        // As importProject, with the default state: the placeholder data
        // and the default settings (the Google API key is kept)
        newProject() {
            if (window.confirm('This will clear all data and reset all settings. Proceed?')) {
                this.cleanSlateAndRecreateChart(() => {
                    restoreAppState(void 0, this.$pinia);
                    this.$announcer.announce('New project loaded.');
                });
            }
        }

    }
});
</script>

<style lang="less" scoped>
</style>
