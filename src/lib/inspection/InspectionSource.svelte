<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { InspectionSourceReference } from './InspectionViewModel';

    interface Props
    {
        selectedSessionKey: string;
        reference: InspectionSourceReference;
    }

    let { selectedSessionKey, reference }: Props = $props();
    let status = $state<'idle' | 'loading' | 'loaded' | 'unavailable' | 'failed'>('idle');
    let sourceJson = $state('');
    let request: AbortController | undefined;

    onDestroy(() => request?.abort());

    async function showSource(): Promise<void>
    {
        if (reference.revision === null || status === 'loading') return;

        request = new AbortController();
        const signal = request.signal;
        status = 'loading';
        const query = new URLSearchParams({
            sessionKey: reference.sessionKey, revision: reference.revision, lineNumber: String(reference.lineNumber)
        });
        if (reference.blockIndex !== null) query.set('blockIndex', String(reference.blockIndex));

        try
        {
            const response = await fetch(`/inspection/${selectedSessionKey}/source?${query}`, { signal });
            if (response.ok)
            {
                sourceJson = await response.text();
                status = 'loaded';
            }
            else
            {
                status = [404, 409, 503].includes(response.status) ? 'unavailable' : 'failed';
            }
        }
        catch
        {
            if (!signal.aborted) status = 'failed';
        }
    }
</script>

{#if reference.revision === null || status === 'unavailable'}
    <p role="status">Source record unavailable. <a href={`/inspection/${selectedSessionKey}`} data-sveltekit-reload>Refresh inspection</a></p>
{:else if status === 'loaded'}
    <details open>
        <summary>Source JSON</summary>
        <pre>{sourceJson}</pre>
    </details>
{:else}
    <button type="button" onclick={showSource} disabled={status === 'loading'}>
        {status === 'loading' ? 'Loading source…' : status === 'failed' ? 'Retry source JSON' : 'Show source JSON'}
    </button>
    {#if status === 'failed'}<p role="status">Could not load the source record.</p>{/if}
{/if}

<style>
    pre
    {
        max-height: 24rem;
        overflow: auto;
        padding: 0.75rem;
        background: #f6f7f9;
        overflow-wrap: anywhere;
        white-space: pre-wrap;
    }
</style>
