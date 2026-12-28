<template>
    <footer>
        <div id="title">
            <a href="https://www.highcharts.com">
                <img
                    alt="Highcharts.com homepage"
                    :src="highchartsIcon"
                >
            </a>
            Highcharts Sonification Studio
        </div>
        <div id="copyright">
            <span
                v-if="version"
                id="version-number"
            >
                v{{ version }}
            </span>
            <span
                v-if="appStatusStore.availableOffline"
                id="offline-status"
            >
                Available offline
            </span>
            © Copyright {{ year }} Highsoft AS - designed in collaboration with Georgia Institute of Technology
        </div>
    </footer>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { mapStores } from 'pinia';
import { useAppStatusStore } from '../../offline/appStatus';
import highchartsIcon from '../assets/highcharts-logo.svg';
import { version } from '../../../../package.json';

export default defineComponent({
    data() {
        return { highchartsIcon, version };
    },
    computed: {
        ...mapStores(useAppStatusStore),
        year: () => new Date().getFullYear()
    }
});
</script>

<style lang="less" scoped>
    footer {
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        padding-left: 10px;
        padding-right: 10px;
        padding-bottom: 10px;
    }

    #copyright {
        font-size: 0.7em;
        margin-top: 8px;
        margin-bottom: 2px;
    }

    #version-number, #offline-status {
        margin-right: 5px;
    }

    #title {
        margin-top: 15px;
        font-size: 0.8em;
        letter-spacing: 0.1em;
        display: flex;
        align-items: center;
        img {
            width: 1rem;
            height: $width;
            margin: 0 8px;
        }
    }
</style>
