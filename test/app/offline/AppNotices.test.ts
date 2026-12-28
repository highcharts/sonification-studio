import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, type Pinia } from 'pinia';
import AppNotices from '../../../src/app/offline/AppNotices.vue';
import { useAppStatusStore } from '../../../src/app/offline/appStatus';

describe('AppNotices.vue', () => {
    let pinia: Pinia;
    let wrapper: VueWrapper;
    const update = () => wrapper.get('.update-ready');
    const saveFailed = () => wrapper.get('.save-failed');
    const button = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!;

    beforeEach(() => {
        pinia = createPinia();
        wrapper = mount(AppNotices, { attachTo: document.body, global: { plugins: [pinia] } });
    });

    afterEach(() => {
        wrapper.unmount();
    });

    test('Shows nothing at first, with empty live regions in place', () => {
        expect(update().isVisible()).toBe(false);
        expect(saveFailed().isVisible()).toBe(false);
        expect(wrapper.get('[role="status"]').text()).toBe('');
        expect(wrapper.get('[role="alert"]').text()).toBe('');
    });

    test('Tells that a new version is ready, and emits update', async () => {
        useAppStatusStore(pinia).setUpdateReady(true);
        await wrapper.vm.$nextTick();
        expect(update().isVisible()).toBe(true);
        expect(wrapper.get('[role="status"]').text()).toContain('keeps your work');
        await button('Update now').trigger('click');
        expect(wrapper.emitted('update')).toHaveLength(1);
    });

    test('Hides the new version on Later', async () => {
        useAppStatusStore(pinia).setUpdateReady(true);
        await wrapper.vm.$nextTick();
        await button('Later').trigger('click');
        expect(update().isVisible()).toBe(false);
        expect(wrapper.emitted('update')).toBeUndefined();
    });

    test('Does not promise to keep work that is not saved', async () => {
        useAppStatusStore(pinia).setUpdateReady(true);
        useAppStatusStore(pinia).setSaveFailed(true);
        await wrapper.vm.$nextTick();
        expect(wrapper.get('[role="status"]').text()).not.toContain('keeps your work');
        expect(wrapper.get('[role="alert"]').text()).toContain('Save Project As');
    });

    test('Shows a failure to save again if it is dismissed and comes back', async () => {
        const status = useAppStatusStore(pinia);
        status.setSaveFailed(true);
        await wrapper.vm.$nextTick();
        await button('Dismiss').trigger('click');
        expect(saveFailed().isVisible()).toBe(false);
        status.setSaveFailed(false);
        await wrapper.vm.$nextTick();
        status.setSaveFailed(true);
        await wrapper.vm.$nextTick();
        expect(saveFailed().isVisible()).toBe(true);
    });
});
