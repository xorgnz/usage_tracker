<script lang="ts">
    import { onDestroy } from 'svelte';
    import SessionSearchResults from './SessionSearchResults.svelte';
    import { SessionSearchSubmission, type SessionSearchState } from './SessionSearchSubmission';
    import { SearchActivityKind, type SessionSearchViewModel } from './SessionSearchViewModel';

    let { projects }: { projects: readonly string[] } = $props();
    let searchState = $state.raw<SessionSearchState>({ result: null, pending: false, issue: null });

    const submission = new SessionSearchSubmission(async (criteria, signal) =>
    {
        const response = await fetch('/monitoring/search', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(criteria),
            signal
        });
        if (!response.ok)
        {
            const body = response.status === 400 ? await response.json().catch(() => null) : null;
            throw new Error(typeof body?.message === 'string' ? body.message : 'Search failed. Try again.');
        }
        return await response.json() as SessionSearchViewModel;
    }, next => { searchState = next; });
    onDestroy(() => submission.dispose());

    function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }): void
    {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const kind = Object.values(SearchActivityKind).find(value => value === values.get('kind'));
        void submission.submit({
            query: String(values.get('query') ?? ''),
            project: String(values.get('project') ?? ''),
            fromDate: String(values.get('fromDate') ?? ''),
            throughDate: String(values.get('throughDate') ?? ''),
            kind,
            model: String(values.get('model') ?? '')
        });
    }
</script>

<section aria-labelledby="session-search-title">
    <h2 id="session-search-title">Search sessions</h2>
    <form onsubmit={submit}>
        <label class="query">
            Search text
            <input type="search" name="query" maxlength="4096" />
        </label>
        <div class="filters">
            <label>
                Project
                <input name="project" list="session-search-projects" maxlength="4096" />
            </label>
            <datalist id="session-search-projects">
                {#each projects as project (project)}<option value={project}></option>{/each}
            </datalist>
            <label>From date (UTC)<input type="date" name="fromDate" /></label>
            <label>Through date (UTC)<input type="date" name="throughDate" /></label>
            <label>
                Activity type
                <select name="kind">
                    <option value="">Any activity</option>
                    <option value={SearchActivityKind.UserMessage}>User message</option>
                    <option value={SearchActivityKind.AssistantMessage}>Assistant message</option>
                    <option value={SearchActivityKind.Thinking}>Thinking</option>
                    <option value={SearchActivityKind.ToolCall}>Tool call</option>
                    <option value={SearchActivityKind.ToolResult}>Tool result</option>
                    <option value={SearchActivityKind.SystemEvent}>System event</option>
                    <option value={SearchActivityKind.Unknown}>Unrecognized activity</option>
                </select>
            </label>
            <label>Model<input name="model" maxlength="4096" /></label>
        </div>
        <button type="submit">Search</button>
    </form>

    <SessionSearchResults state={searchState} />
</section>

<style>
    section
    {
        margin-bottom: 1.5rem;
        padding: 1rem;
        border: 1px solid #dce1e8;
        border-radius: 0.5rem;
        background: white;
    }

    h2
    {
        margin-top: 0;
    }

    form
    {
        display: grid;
        gap: 0.75rem;
        justify-items: start;
    }

    .query, .filters
    {
        width: 100%;
    }

    .filters
    {
        display: grid;
        gap: 0.5rem 0.75rem;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
    }

    label
    {
        display: grid;
        gap: 0.2rem;
    }

    input, select, button
    {
        min-width: 0;
        padding: 0.35rem 0.5rem;
        font: inherit;
    }
</style>
