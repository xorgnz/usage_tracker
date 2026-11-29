<script lang="ts">
    import MonitoringUsage from '../monitoring/MonitoringUsage.svelte';
    import InspectionSource from './InspectionSource.svelte';
    import type { InspectionActivityViewModel, InspectionConversationViewModel, InspectionDiagnosticViewModel, InspectionResponseUsageViewModel, InspectionUsageViewModel } from './InspectionViewModel';

    interface Props
    {
        conversation: InspectionConversationViewModel;
        family: readonly InspectionConversationViewModel[];
        usage: InspectionUsageViewModel | null;
    }

    let { conversation, family, usage }: Props = $props();
    const labels: Record<InspectionActivityViewModel['kind'], string> = {
        text: 'Message', thinking: 'Thinking', 'tool-call': 'Tool call', 'tool-result': 'Tool result', 'system-event': 'System event', unknown: 'Unrecognized record'
    };

    let agents = $derived(new Map(family.map(member => [member.sessionKey, member.agentId])));
    let activities = $derived([...conversation.leadingActivities, ...conversation.turns.flatMap(turn => turn.activities)]);
    let calculations = $derived(new Map(usage?.calculations.map(graph => [graph.id, graph])));
    let firstActivity = $derived.by(() =>
    {
        const indexed = new Map<number, string>();
        for (const item of activities)
        {
            if (!indexed.has(item.source.lineNumber)) indexed.set(item.source.lineNumber, item.id);
        }
        return indexed;
    });
    let responsePlacements = $derived.by(() =>
    {
        const indexed = new Map<string | undefined, InspectionResponseUsageViewModel[]>();
        for (const response of usage?.responses ?? [])
        {
            const id = response.observationLines.map(line => firstActivity.get(line)).find(candidate => candidate !== undefined);
            const entries = indexed.get(id) ?? [];
            entries.push(response);
            indexed.set(id, entries);
        }
        return indexed;
    });
    let standaloneDiagnostics = $derived(conversation.diagnostics.filter(diagnostic =>
        !diagnostic.locations.some(location => location.sessionKey === conversation.sessionKey && firstActivity.has(location.lineNumber))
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
    {@const location = `${item.source.lineNumber}.${item.source.blockIndex ?? 'record'}`}
    {@const substep = usage?.substeps[location]}
    {@const sharedResponse = usage?.sharedResponses[location]}
    <li id={item.id} class="activity">
        {#if item.source.blockIndex !== null && firstActivity.get(item.source.lineNumber) === item.id}
            <span id={`${item.source.sessionKey}.${item.source.lineNumber}.record`}></span>
        {/if}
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
        {#each responsePlacements.get(item.id) ?? [] as response (response.line)}
            <div id={`response-usage-${response.line}`}>
                <MonitoringUsage label="Assistant response usage" amount={response.usage} {calculations} />
            </div>
        {/each}
        {#if substep}
            <details>
                <summary>Substep usage</summary>
                {#if sharedResponse !== undefined}
                    <p>The share for this substep is unknown. <a href={`#response-usage-${sharedResponse}`}>See response total</a>.</p>
                {/if}
                <MonitoringUsage label="Substep totals" amount={substep} {calculations} />
            </details>
        {/if}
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
    <MonitoringUsage label="Session usage" amount={usage?.own ?? null} {calculations} />
    {#if usage?.combined}<MonitoringUsage label="Session and subagents" amount={usage.combined} {calculations} />{/if}
    {#each responsePlacements.get(undefined) ?? [] as response (response.line)}
        <div id={`response-usage-${response.line}`}>
            <MonitoringUsage label="Assistant response usage" amount={response.usage} {calculations} />
        </div>
    {/each}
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
            {#if usage?.turns[turn.initiatingMessage.lineNumber]}
                <MonitoringUsage label="Turn usage" amount={usage.turns[turn.initiatingMessage.lineNumber] ?? null} {calculations} />
            {/if}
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
