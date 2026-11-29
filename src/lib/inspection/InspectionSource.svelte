<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { InspectionSourceReference } from './InspectionViewModel';

    interface Props
    {
        selectedSessionKey: string;
        reference: InspectionSourceReference;
        onRefresh?: () => void;
    }

    let { selectedSessionKey, reference, onRefresh }: Props = $props();
    let status = $state<'idle' | 'loading' | 'loaded' | 'unavailable' | 'failed'>('idle');
    let sourceJson = $state('');
    let requestedRevision = $state<string | null>(null);
    let loadedRevision = $state<string | null>(null);
    let referenceChanged = $derived(requestedRevision !== reference.revision);
    let unavailable = $derived(reference.revision === null || (status === 'unavailable' && !referenceChanged));
    let request: AbortController | undefined;

    onDestroy(() => request?.abort());

    async function showSource(): Promise<void>
    {
        if (reference.revision === null || status === 'loading') return;

        const revision = reference.revision;
        requestedRevision = revision;
        request = new AbortController();
        const signal = request.signal;
        status = 'loading';
        const query = new URLSearchParams({
            sessionKey: reference.sessionKey, revision, lineNumber: String(reference.lineNumber)
        });
        if (reference.blockIndex !== null) query.set('blockIndex', String(reference.blockIndex));

        try
        {
            const response = await fetch(`/inspection/${selectedSessionKey}/source?${query}`, { signal });
            if (response.ok)
            {
                sourceJson = await response.text();
                loadedRevision = revision;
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

{#snippet refreshInspection()}
    {#if onRefresh}
        <button type="button" onclick={onRefresh}>Refresh inspection</button>
    {:else}
        <a href={`/inspection/${selectedSessionKey}`} data-sveltekit-reload>Refresh inspection</a>
    {/if}
{/snippet}

{#if loadedRevision !== null}
    <details open>
        <summary>Source JSON</summary>
        {#if loadedRevision !== reference.revision}<p>This JSON came from the previously loaded revision.</p>{/if}
        <pre>{sourceJson}</pre>
        {#if unavailable}
            <p role="status">Current source record unavailable. {@render refreshInspection()}</p>
        {:else if loadedRevision !== reference.revision}
            <button type="button" onclick={showSource} disabled={status === 'loading'}>
                {status === 'loading' ? 'Loading source...' : 'Load current source JSON'}
            </button>
            {#if status === 'failed'}<p role="status">Could not load the current source record.</p>{/if}
        {/if}
    </details>
{:else if unavailable}
    <p role="status">Source record unavailable. {@render refreshInspection()}</p>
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
