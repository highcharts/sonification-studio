import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, type Pinia } from 'pinia';
import AppNotices from '../../../src/app/offline/AppNotices.vue';
import { useAppStatusStore } from '../../../src/app/offline/appStatus';

describe('AppNotices.vue', () => {
    let pinia: Pinia;
    let wrapper: VueWrapper;
    const isShown = (notice: 'update-ready' | 'save-failed') => wrapper.get('.' + notice).classes('shown') &&
        wrapper.get(`.${notice} p`).text() !== '';
    const button = (text: string) => wrapper.findAll('button').find((b) => b.text() === text)!;

    beforeEach(() => {
        pinia = createPinia();
        wrapper = mount(AppNotices, { attachTo: document.body, global: { plugins: [pinia] } });
    });

    afterEach(() => {
        wrapper.unmount();
    });

    test('Shows nothing at first, with empty live regions in place that are not hidden', () => {
        expect(wrapper.findAll('button')).toHaveLength(0);
        expect(wrapper.get('section').attributes('aria-label')).toBeUndefined();
        for (const role of ['status', 'alert']) {
            const region = wrapper.get(`[role="${role}"]`);
            expect(region.text()).toBe('');
            // Also not by an element around it
            expect(region.isVisible()).toBe(true);
        }
    });

    test('Announces with the same live regions', async () => {
        const regions = ['status', 'alert'].map((role) => wrapper.get(`[role="${role}"]`).element);
        useAppStatusStore(pinia).setUpdateBuildId('bbb');
        useAppStatusStore(pinia).setSaveFailed(true);
        await wrapper.vm.$nextTick();
        expect(wrapper.get('section').attributes('aria-label')).toBe('App notices');
        expect(['status', 'alert'].map((role) => wrapper.get(`[role="${role}"]`).element)).toEqual(regions);
        regions.forEach((region) => expect(region.textContent?.trim()).not.toBe(''));
    });

    test('Tells that a new version is ready, and emits update', async () => {
        useAppStatusStore(pinia).setUpdateBuildId('bbb');
        await wrapper.vm.$nextTick();
        expect(isShown('update-ready')).toBe(true);
        expect(wrapper.get('[role="status"]').text()).toContain('keeps your work');
        await button('Update now').trigger('click');
        expect(wrapper.emitted('update')).toHaveLength(1);
    });

    test('Hides the new version on Later', async () => {
        useAppStatusStore(pinia).setUpdateBuildId('bbb');
        await wrapper.vm.$nextTick();
        await button('Later').trigger('click');
        expect(isShown('update-ready')).toBe(false);
        expect(wrapper.emitted('update')).toBeUndefined();
    });

    test('Does not promise to keep work that is not saved', async () => {
        useAppStatusStore(pinia).setUpdateBuildId('bbb');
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
        expect(isShown('save-failed')).toBe(false);
        status.setSaveFailed(false);
        await wrapper.vm.$nextTick();
        status.setSaveFailed(true);
        await wrapper.vm.$nextTick();
        expect(isShown('save-failed')).toBe(true);
    });

    test('Tells that the app is updating, if it takes a while', async () => {
        const status = useAppStatusStore(pinia);
        status.setUpdateBuildId('bbb');
        status.setUpdating(true);
        await wrapper.vm.$nextTick();
        expect(wrapper.get('[role="status"]').text()).toContain('Updating the app');
        expect(wrapper.findAll('button')).toHaveLength(0);
    });

    test('Tells about a newer version after Later', async () => {
        const status = useAppStatusStore(pinia);
        status.setUpdateBuildId('bbb');
        await wrapper.vm.$nextTick();
        await button('Later').trigger('click');
        status.setUpdateBuildId('ccc');
        await wrapper.vm.$nextTick();
        expect(isShown('update-ready')).toBe(true);
    });

    describe('Focus', () => {
        const addToPage = (html: string) => {
            document.body.insertAdjacentHTML('afterbegin', html);
            return document.body.firstElementChild as HTMLElement;
        };
        let added: HTMLElement[];

        beforeEach(async () => {
            added = [addToPage('<input id="field">'), addToPage('<h1 id="initialFocusElement" tabindex="-1">App</h1>')];
            useAppStatusStore(pinia).setUpdateBuildId('bbb');
            await wrapper.vm.$nextTick();
        });

        afterEach(() => {
            added.forEach((element) => element.remove());
        });

        const choose = async (text: string) => {
            button(text).element.focus();
            await button(text).trigger('click');
            await wrapper.vm.$nextTick();
        };

        test('Moves back to where it was when a notice is dismissed', async () => {
            added[0].focus();
            await choose('Later');
            expect(document.activeElement).toBe(added[0]);
        });

        test('Does not scroll the page', async () => {
            added[0].focus();
            const focus = vi.spyOn(added[0], 'focus');
            await choose('Later');
            expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        });

        test('Moves back when the app is updating, and the buttons go', async () => {
            added[0].focus();
            button('Update now').element.focus();
            useAppStatusStore(pinia).setUpdating(true);
            await wrapper.vm.$nextTick();
            await wrapper.vm.$nextTick();
            expect(document.activeElement).toBe(added[0]);
        });

        test('Moves to the heading if that element is gone', async () => {
            added[0].focus();
            button('Later').element.focus();
            added[0].remove();
            await choose('Later');
            expect(document.activeElement).toBe(added[1]);
        });

        test('Moves to the other notice if there is one', async () => {
            useAppStatusStore(pinia).setSaveFailed(true);
            await wrapper.vm.$nextTick();
            added[0].focus();
            await choose('Dismiss');
            expect(document.activeElement).toBe(button('Update now').element);
            await choose('Later');
            expect(document.activeElement).toBe(added[0]);
        });

        test('Moves too when the notice goes away by itself', async () => {
            added[0].focus();
            button('Later').element.focus();
            useAppStatusStore(pinia).setUpdateBuildId(null);
            await wrapper.vm.$nextTick();
            await wrapper.vm.$nextTick();
            expect(document.activeElement).toBe(added[0]);
        });

        test('Is left alone when it is elsewhere', async () => {
            added[0].focus();
            useAppStatusStore(pinia).setUpdateBuildId(null);
            await wrapper.vm.$nextTick();
            await wrapper.vm.$nextTick();
            expect(document.activeElement).toBe(added[0]);
        });
    });
});
