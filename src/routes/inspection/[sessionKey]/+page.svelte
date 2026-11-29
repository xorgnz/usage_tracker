<script lang="ts">
    import { tick } from 'svelte';
    import { InspectionRefreshController } from '../../../lib/inspection/InspectionRefreshController';
    import type { InspectionViewModel } from '../../../lib/inspection/InspectionViewModel';
    import InspectionTimeline from '../../../lib/inspection/InspectionTimeline.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();
    let current = $state.raw<{ initial: InspectionViewModel; snapshot: InspectionViewModel; failed: boolean }>();
    let refresh = $state<(() => void)>();
    let inspection = $derived(current?.initial === data.inspection ? current.snapshot : data.inspection);
    let refreshFailed = $derived(current?.initial === data.inspection && current.failed);

    $effect(() =>
    {
        if (data.searchTargetUnavailable) return;
        const initial = data.inspection;
        let active = true;
        const controller = new InspectionRefreshController(document, initial, async (key, signal) =>
        {
            const response = await fetch(`/inspection/${key}/refresh`, { signal });
            if (!response.ok) throw new Error('Inspection refresh failed.');
            return await response.json() as InspectionViewModel;
        }, async ({ snapshot, failed }) =>
        {
            // Keep the same visible activity at its current viewport offset when earlier content changes.
            const x = Math.floor(window.innerWidth * 0.75);
            const anchor = [24, 96, 160].map(y => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-inspection-anchor]'))
                .find(element => element !== undefined);
            const top = anchor?.getBoundingClientRect().top;
            const scrollY = window.scrollY;
            current = { initial, snapshot, failed };
            await tick();
            if (!active || data.inspection !== initial || window.scrollY !== scrollY || top === undefined || !anchor) return;

            const updated = document.getElementById(anchor.id);
            if (!updated) return;
            const delta = updated.getBoundingClientRect().top - top;
            if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: 'instant' });
        });
        refresh = () => void controller.refresh();
        return () =>
        {
            active = false;
            controller.dispose();
        };
    });
    let selected = $derived(inspection.conversations.find(conversation => conversation.sessionKey === inspection.selectedSessionKey));
</script>

<svelte:head>
    <title>Conversation inspection</title>
</svelte:head>

<h1>Conversation inspection</h1>

{#if data.searchTargetUnavailable}
    <p role="status">This search result is no longer available in the recorded revision.</p>
    <a href={`/inspection/${inspection.selectedSessionKey}`}>Open the current conversation</a>
{:else if selected}
    <p>{selected.agentId === null ? 'Session' : 'Subagent'} <code>{selected.agentId ?? selected.sessionId}</code></p>
    {#if inspection.conversations.length > 1}
        <nav aria-label="Conversation family">
            <ul>
                {#each inspection.conversations as member (member.sessionKey)}
                    <li>
                        {#if member.sessionKey === selected.sessionKey}
                            <span aria-current="page">{member.agentId === null ? 'Main conversation' : `Subagent ${member.agentId}`}</span>
                        {:else if member.available}
                            <a href={`/inspection/${member.sessionKey}`}>{member.agentId === null ? 'Main conversation' : `Subagent ${member.agentId}`}</a>
                        {:else}
                            <span>Subagent {member.agentId} (unavailable)</span>
                        {/if}
                    </li>
                {/each}
            </ul>
        </nav>
    {/if}
    {#if selected.parentKey && selected.invocationActivityId}
        <p><a href={`/inspection/${selected.parentKey}#${selected.invocationActivityId}`}>Go to invoking tool call</a></p>
    {/if}
    {#if inspection.stale || refreshFailed}
        <p role="status">Inspection data may be stale. The last available view is still shown.</p>
    {/if}
    {#each inspection.diagnostics as diagnostic}
        <p>{diagnostic.message}</p>
    {/each}
    {#key selected.sessionKey}
        <InspectionTimeline conversation={selected} family={inspection.conversations} usage={inspection.usage} onRefresh={refresh} />
    {/key}
{/if}

<style>
    nav ul
    {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem 1rem;
        padding: 0;
        list-style: none;
    }

    [aria-current='page']
    {
        font-weight: 600;
    }
</style>
