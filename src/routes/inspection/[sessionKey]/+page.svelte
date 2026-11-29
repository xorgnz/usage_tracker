<script lang="ts">
    import InspectionTimeline from '../../../lib/inspection/InspectionTimeline.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();
    let inspection = $derived(data.inspection);
    let selected = $derived(inspection.conversations.find(conversation => conversation.sessionKey === inspection.selectedSessionKey));
</script>

<svelte:head>
    <title>Conversation inspection</title>
</svelte:head>

<h1>Conversation inspection</h1>

{#if selected}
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
    {#if inspection.stale}<p role="status">Inspection data may be stale.</p>{/if}
    {#each inspection.diagnostics as diagnostic}
        <p>{diagnostic.message}</p>
    {/each}
    {#key selected.sessionKey}
        <InspectionTimeline conversation={selected} family={inspection.conversations} usage={inspection.usage} />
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
