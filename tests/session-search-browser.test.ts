import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from 'svelte/server';
import { MonitoringRefreshController } from '../src/lib/monitoring/MonitoringRefreshController';
import MonitoringWorkspace from '../src/lib/monitoring/MonitoringWorkspace.svelte';
import SessionSearchResults from '../src/lib/search/SessionSearchResults.svelte';
import { SessionSearchSubmission, type SessionSearchState } from '../src/lib/search/SessionSearchSubmission';
import type { SessionSearchCriteria, SessionSearchViewModel } from '../src/lib/search/SessionSearchViewModel';
import { MonitoringSnapshotProjection } from '../src/lib/server/monitoring/MonitoringSnapshotProjection';
import { SessionSearchService } from '../src/lib/server/search/SessionSearchService';
import { SessionDiscoveryStatus } from '../src/lib/sessions/SessionDiscoveryViewModel';
import { ConversationFixture as C } from './support/ConversationFixture';
import { MonitoringFixture as M } from './support/MonitoringFixture';

async function workspace()
{
    const fixture = new M();
    const child = fixture.file('project', 'parent', 'worker');
    const parent = fixture.file('project', 'parent', null, [child]);
    const user = C.user();
    const entry = { ...user, message: { ...user.message, content: '<script>example result</script>' } };
    fixture.sessions = [parent];
    fixture.records.set(parent.path, [entry]);
    fixture.records.set(child.path, [entry]);
    const coordinator = fixture.coordinator();
    const search = new SessionSearchService(coordinator);
    const result = await search.search({ query: 'example result' });
    const monitoring = new MonitoringSnapshotProjection(await coordinator.refresh()).project({ expandedSessionKeys: [], explanationIds: [] });
    return { coordinator, monitoring, result };
}

function results(state: SessionSearchState): string
{
    return render(SessionSearchResults, { props: { state } }).body;
}

test('monitoring renders the search form and search renders grouped, loading, empty, partial, and error states', async () =>
{
    const { monitoring, result } = await workspace();
    const markup = render(MonitoringWorkspace, { props: { initial: monitoring } }).body;
    assert.match(markup, /Search sessions/);
    for (const name of ['query', 'project', 'fromDate', 'throughDate', 'kind', 'model'])
    {
        assert.ok(markup.includes('name="' + name + '"'), name);
    }
    assert.match(markup, /option value="project"/);
    const shown = results({ result, pending: false, issue: null });
    assert.match(shown, /<details[^>]*>[\s\S]*Session parent[\s\S]*<details[^>]*>[\s\S]*Subagent worker/);
    assert.match(shown, /target="_blank" rel="noopener"/);
    assert.match(shown, /&lt;script>example result/);
    assert.ok(!shown.includes('<script>example result</script>'));
    assert.match(results({ result, pending: true, issue: null }), /Searching sessions[\s\S]*previous search/);
    assert.match(results({ result, pending: false, issue: 'Search failed.' }), /role="alert">Search failed/);
    const empty = { ...result, groups: [] };
    assert.match(results({ result: empty, pending: false, issue: null }), /No matches\./);
    const partial = { ...empty, status: SessionDiscoveryStatus.Partial };
    assert.match(results({ result: partial, pending: false, issue: null }), /Some activity was unavailable[\s\S]*No matches in available records/);
    const failed = { ...empty, status: SessionDiscoveryStatus.Failed };
    assert.match(results({ result: failed, pending: false, issue: null }), /Session discovery failed/);
});

class PendingSearch
{
    resolve!: (result: SessionSearchViewModel) => void;
    reject!: (reason: Error) => void;
    readonly promise = new Promise<SessionSearchViewModel>((resolve, reject) =>
    {
        this.resolve = resolve;
        this.reject = reject;
    });
}

test('a newer submission wins, while monitoring refresh and failed submissions leave displayed results intact', async context =>
{
    const { coordinator, monitoring, result } = await workspace();
    const requests: { criteria: SessionSearchCriteria; signal: AbortSignal; pending: PendingSearch }[] = [];
    const states: SessionSearchState[] = [];
    const search = new SessionSearchSubmission((criteria, signal) =>
    {
        const pending = new PendingSearch();
        requests.push({ criteria, signal, pending });
        return pending.promise;
    }, state => states.push(state));
    context.after(() => search.dispose());
    const old = search.submit({ query: 'old' });
    const current = search.submit({ query: 'current' });
    assert.ok(requests[0].signal.aborted);
    requests[1].pending.resolve(result);
    await current;
    requests[0].pending.resolve({ ...result, groups: [] });
    await old;
    assert.deepEqual(states.at(-1), { result, pending: false, issue: null });

    // The monitoring controller refreshes against the same source without submitting a search.
    class TestPage extends EventTarget { readonly hidden = false; }
    const refresh = new MonitoringRefreshController(new TestPage() as unknown as Document, monitoring, async selection =>
        new MonitoringSnapshotProjection(await coordinator.refresh()).project(selection), () => {});
    context.after(() => refresh.dispose());
    const shown = results(states.at(-1)!);
    await refresh.refresh();
    assert.equal(requests.length, 2);
    assert.equal(results(states.at(-1)!), shown);

    const failed = search.submit({ query: 'failed' });
    assert.equal(states.at(-1)?.result, result);
    assert.ok(states.at(-1)?.pending);
    requests[2].pending.reject(new Error('Offline'));
    await failed;
    assert.deepEqual(states.at(-1), { result, pending: false, issue: 'Offline' });

    const pending = search.submit({ query: 'navigation away' });
    search.dispose();
    assert.ok(requests[3].signal.aborted);
    const published = states.length;
    requests[3].pending.resolve({ ...result, groups: [] });
    await pending;
    assert.equal(states.length, published);
});
