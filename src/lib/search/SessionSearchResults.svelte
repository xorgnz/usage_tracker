<script lang="ts">
    import { SessionDiscoveryStatus } from '../sessions/SessionDiscoveryViewModel';
    import type { SessionSearchState } from './SessionSearchSubmission';
    import { SearchActivityKind } from './SessionSearchViewModel';

    let { state }: { state: SessionSearchState } = $props();
    let result = $derived(state.result);

    const labels: Record<SearchActivityKind, string> = {
        [SearchActivityKind.UserMessage]: 'User message',
        [SearchActivityKind.AssistantMessage]: 'Assistant message',
        [SearchActivityKind.Thinking]: 'Thinking',
        [SearchActivityKind.ToolCall]: 'Tool call',
        [SearchActivityKind.ToolResult]: 'Tool result',
        [SearchActivityKind.SystemEvent]: 'System event',
        [SearchActivityKind.Unknown]: 'Unrecognized activity'
    };
</script>

{#if state.pending}<p role="status">Searching sessions…</p>{/if}
{#if state.issue}<p role="alert">{state.issue}</p>{/if}
{#if result}
    {#if state.pending || state.issue}<p>Showing results from the previous search.</p>{/if}
    {#key result}
        {#if result.status === SessionDiscoveryStatus.Failed}
            <p role="status">{result.groups.length ? 'Session discovery failed. Showing matches from retained records.' : 'Session discovery failed.'}</p>
        {:else if result.status === SessionDiscoveryStatus.Partial}
            <p role="status">Some activity was unavailable. Results cover the records that could be searched.</p>
        {/if}
        
        {#if result.groups.length}
            <h3>Search results</h3>
            {#each result.groups as group (group.sessionKey)}
                <details>
                    <summary>
                        <strong>{group.project}</strong>
                        {#if group.agentId === null}
                            <span>Session {group.sessionId}</span>
                        {:else}
                            <span>Subagent {group.agentId} · Session {group.sessionId}</span>
                        {/if}
                        <span>{group.hits.length} {group.hits.length === 1 ? 'match' : 'matches'}</span>
                    </summary>
                    <ol>
                        {#each group.hits as hit}
                            <li>
                                {#if hit.href}
                                    <a href={hit.href} target="_blank" rel="noopener">{labels[hit.kind]}</a>
                                {:else}
                                    <span>{labels[hit.kind]} · Inspection location unavailable</span>
                                {/if}
                                {#if hit.timestamp}<time datetime={hit.timestamp}>{hit.timestamp}</time>{:else}<span>Time unknown</span>{/if}
                                <span>{hit.model ?? 'Model unknown'}</span>
                                {#if hit.snippet !== null}<p>{hit.snippet}</p>{/if}
                            </li>
                        {/each}
                    </ol>
                </details>
            {/each}
        {:else if result.status !== SessionDiscoveryStatus.Failed}
            <p role="status">{result.status === SessionDiscoveryStatus.Partial ? 'No matches in available records.' : 'No matches.'}</p>
        {/if}
    {/key}
{/if}

<style>
    details
    {
        margin: 0.5rem 0;
        padding: 0.65rem 0.8rem;
        border: 1px solid #dce1e8;
        border-radius: 0.4rem;
        overflow-wrap: anywhere;
    }

    summary
    {
        cursor: pointer;
    }

    summary span, li span, time
    {
        margin-left: 0.5rem;
        color: #516177;
        font-size: 0.875rem;
    }

    li + li
    {
        margin-top: 0.6rem;
    }

    li p
    {
        margin: 0.2rem 0 0;
        white-space: pre-wrap;
    }
</style>
