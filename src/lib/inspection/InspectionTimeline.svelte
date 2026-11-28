<script lang="ts">
    import InspectionSource from './InspectionSource.svelte';
    import type { InspectionActivityViewModel, InspectionConversationViewModel, InspectionDiagnosticViewModel } from './InspectionViewModel';

    interface Props
    {
        conversation: InspectionConversationViewModel;
        family: readonly InspectionConversationViewModel[];
    }

    let { conversation, family }: Props = $props();
    const labels: Record<InspectionActivityViewModel['kind'], string> = {
        text: 'Message', thinking: 'Thinking', 'tool-call': 'Tool call', 'tool-result': 'Tool result', 'system-event': 'System event', unknown: 'Unrecognized record'
    };

    let agents = $derived(new Map(family.map(member => [member.sessionKey, member.agentId])));
    let activities = $derived([...conversation.leadingActivities, ...conversation.turns.flatMap(turn => turn.activities)]);
    let displayedLines = $derived(new Set(activities.map(activity => activity.source.lineNumber)));
    let standaloneDiagnostics = $derived(conversation.diagnostics.filter(diagnostic =>
        !diagnostic.locations.some(location => location.sessionKey === conversation.sessionKey && displayedLines.has(location.lineNumber))
    ));
</script>

{#snippet diagnostics(items: readonly InspectionDiagnosticViewModel[])}
    {#if items.length}
        <ul class="notes" aria-label="Diagnostics">
            {#each items as item}
                <li>{item.message}</li>
            {/each}
        </ul>
    {/if}
{/snippet}

{#snippet activity(item: InspectionActivityViewModel)}
    {@const long = item.text.reduce((length, part) => length + part.length, 0) > 480 || item.text.some(part => part.split('\n').length > 8)}
    <li id={item.id} class="activity">
        <div class="activity-heading">
            <strong>{item.role && item.kind === 'text' ? (item.role === 'user' ? 'User message' : 'Assistant message') : labels[item.kind]}</strong>
            {#if item.label}<span>{item.label}</span>{/if}
            {#if item.model}<span>{item.model}</span>{/if}
            {#if item.timestamp}<time datetime={item.timestamp}>{item.timestamp}</time>{/if}
            {#if item.chronologyUncertain}<span>Time uncertain</span>{/if}
            {#if item.status !== 'complete' && item.status !== 'unknown'}<span class="status">{item.status}</span>{/if}
        </div>
        {#if long}
            <details>
                <summary>Show full content</summary>
                {#each item.text as part}<p class="transcript">{part}</p>{/each}
            </details>
        {:else}
            {#each item.text as part}<p class="transcript">{part}</p>{/each}
        {/if}
        {@render diagnostics(item.diagnostics)}
        {#if item.subagentKeys.length}
            <ul>
                {#each item.subagentKeys as key (key)}
                    <li><a href={`/inspection/${key}`}>Open subagent {agents.get(key) ?? key}</a></li>
                {/each}
            </ul>
        {/if}
        {#key item.source.revision}
            <InspectionSource selectedSessionKey={conversation.sessionKey} reference={item.source} />
        {/key}
    </li>
{/snippet}

<section aria-label="Conversation timeline">
    {#if conversation.deferredTrailingRecord}<p>The last record is still being written.</p>{/if}
    {@render diagnostics(standaloneDiagnostics)}
    {#if !conversation.leadingActivities.length && !conversation.turns.length}
        <p>No activity has been recorded.</p>
    {/if}
    {#if conversation.leadingActivities.length}
        <ol class="activities">
            {#each conversation.leadingActivities as item (item.id)}
                {@render activity(item)}
            {/each}
        </ol>
    {/if}
    {#each conversation.turns as turn, index (turn.id)}
        <section class="turn" aria-labelledby={turn.id}>
            <h2 id={turn.id}>Turn {index + 1} <span class="status">{turn.status}</span></h2>
            {#if !turn.activities.some(item => item.source.lineNumber === turn.initiatingMessage.lineNumber)}
                {#key turn.initiatingMessage.revision}
                    <InspectionSource selectedSessionKey={conversation.sessionKey} reference={turn.initiatingMessage} />
                {/key}
            {/if}
            <ol class="activities">
                {#each turn.activities as item (item.id)}
                    {@render activity(item)}
                {/each}
            </ol>
        </section>
    {/each}
</section>

<style>
    .turn
    {
        margin-top: 1.5rem;
    }

    h2
    {
        font-size: 1.15rem;
    }

    .activities
    {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .activity
    {
        min-width: 0;
        margin: 0.5rem 0;
        padding: 0.75rem;
        border: 1px solid #dce1e8;
        border-radius: 0.5rem;
        background: white;
        overflow-wrap: anywhere;
        scroll-margin-top: 1rem;
    }

    .activity:target
    {
        outline: 2px solid #225cc5;
    }

    .activity-heading
    {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem 0.75rem;
        margin-bottom: 0.4rem;
    }

    .activity-heading span, .activity-heading time, .status
    {
        color: #516177;
        font-size: 0.875rem;
    }

    .status
    {
        font-weight: normal;
    }

    .transcript
    {
        margin: 0.5rem 0;
        white-space: pre-wrap;
    }

    .notes
    {
        color: #774812;
    }
</style>
