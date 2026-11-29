import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render } from 'svelte/server';
import { InspectionRefreshController } from '../src/lib/inspection/InspectionRefreshController';
import InspectionSource from '../src/lib/inspection/InspectionSource.svelte';
import type { InspectionViewModel } from '../src/lib/inspection/InspectionViewModel';
import MonitoringSessionCard from '../src/lib/monitoring/MonitoringSessionCard.svelte';
import { InspectionProjection } from '../src/lib/server/inspection/InspectionProjection';
import { MonitoringSnapshotProjection } from '../src/lib/server/monitoring/MonitoringSnapshotProjection';
import InspectionPage from '../src/routes/inspection/[sessionKey]/+page.svelte';
import { ConversationFixture as C } from './support/ConversationFixture';
import { MonitoringFixture as M } from './support/MonitoringFixture';

async function inspectionFixture()
{
    const fixture = new M();
    const child = fixture.file('project', 'parent', 'worker');
    const parent = fixture.file('project', 'parent', null, [child]);
    fixture.sessions = [parent, fixture.file('other')];
    const time = '2026-10-01T00:00:01Z';
    const response = C.assistant([C.call(), C.text('<script>fixture</script>' + 'a'.repeat(500))], time);
    const known = { ...response, message: {
        ...response.message, model: 'claude-sonnet-5', usage: { ...response.message.usage, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    } };
    const unknown = C.assistant([C.text('Unknown rate')], '2026-10-01T00:00:03Z', 'end_turn', 'other-response');
    unknown.message.id = 'other-response';
    fixture.records.set(parent.path, [
        { type: 'system', subtype: 'local_command', timestamp: '2026-09-30T23:59:59Z' },
        C.user('2026-10-01T00:00:00Z'),
        C.result('call', 'worker', '2026-10-01T00:00:02Z'),
        known,
        { type: 'future', secret: 'UNRECOGNIZED_FIELD' },
        { ...known, uuid: 'repeat-observation', message: { ...known.message, content: [C.text('Repeated observation')] } },
        unknown
    ]);
    fixture.records.set(child.path, [C.user('invalid'), C.assistant()]);
    const snapshot = await fixture.coordinator().refresh();
    const monitoring = new MonitoringSnapshotProjection(snapshot).project({ expandedSessionKeys: [], explanationIds: [] });
    const session = monitoring.sessions.find(row => row.sessionId === 'parent' && row.agentId === null && row.projectPath === 'project');
    const worker = monitoring.sessions.find(row => row.agentId === 'worker');
    assert.ok(session && worker);
    const projection = new InspectionProjection();
    const view = projection.project(snapshot, session.key);
    const childView = projection.project(snapshot, worker.key);
    assert.ok(view && childView);
    return { view, childView, session, worker };
}

test('projected timelines preserve chronology, uncertainty, family links and shared-response attribution', async () =>
{
    const { view, childView, session, worker } = await inspectionFixture();
    assert.equal(view.conversations.length, 2);
    const parent = view.conversations.find(row => row.sessionKey === session.key);
    const child = view.conversations.find(row => row.sessionKey === worker.key);
    assert.ok(parent && child);
    assert.equal(parent.leadingActivities[0].kind, 'system-event');
    const items = parent.turns[0].activities;
    assert.deepEqual([...new Set(items.map(activity => activity.source.lineNumber))], [2, 4, 6, 5, 3, 7]);
    const future = items.find(activity => activity.kind === 'unknown');
    assert.ok(future);
    assert.ok(future.diagnostics.some(diagnostic => diagnostic.code === 'unknown-record'));
    assert.ok(future.chronologyUncertain);
    assert.ok(child.turns[0].activities[0].diagnostics.some(diagnostic => diagnostic.code === 'uncertain-chronology'));
    const call = items.find(item => item.kind === 'tool-call');
    assert.ok(call);
    assert.equal(child.invocationActivityId, call.id);
    assert.deepEqual(call.subagentKeys, [worker.key]);
    assert.equal(childView.rootSessionKey, parent.sessionKey);
    assert.ok(!JSON.stringify(view).includes('UNRECOGNIZED_FIELD'));

    const usage = view.usage;
    assert.ok(usage?.own && usage.combined && usage.turns[2]);
    assert.equal(usage.responses.length, 2);
    const [known, partial] = usage.responses;
    assert.deepEqual(known.observationLines, [4, 6]);
    assert.equal(known.usage.cost.knownSubtotal, '0.0004');
    assert.equal(known.usage.cost.unresolvedTermCount, 0);
    assert.ok(partial.usage.cost.unresolvedTermCount > 0);
    assert.equal(usage.own.cost.knownSubtotal, '0.0004');
    assert.deepEqual(usage.own.categories.map(category => category.category), ['input', 'output', 'cache-read', 'cache-write']);
    assert.equal(usage.sharedResponses['4.0'], 4);
    assert.equal(usage.substeps['4.0']?.cost.knownSubtotal, '0');
    const tokens = usage.substeps['4.0']?.categories.find(category => category.category === 'output')?.tokens;
    assert.ok(tokens && tokens.unresolvedTermCount > 0);
    const graph = usage.calculations.find(candidate => candidate.id === tokens.explanationId);
    assert.ok(graph?.nodes.some(node => node.sharedTotalId !== null));
});

test('inspection markup shows navigation, timeline, source controls and expandable explanation evidence', async () =>
{
    const { view, childView, session, worker } = await inspectionFixture();
    const html = render(InspectionPage, { props: { data: { inspection: view } } }).body;
    assert.match(html, /System event[\s\S]*Turn 1[\s\S]*User message[\s\S]*Tool call[\s\S]*Unrecognized record/);
    assert.match(html, /<details><summary>Show full content/);
    assert.ok(html.includes('&lt;script>fixture'));
    assert.ok(!html.includes('<script>fixture</script>'));
    assert.match(html, /Show source JSON/);
    assert.match(html, /Known subtotal 0\.0004 USD/);
    assert.match(html, /Missing inputs:[\s\S]*Calculation and evidence[\s\S]*Rate source:[\s\S]*Source records/);
    assert.equal((html.match(/id="response-usage-4"/gu) ?? []).length, 1);
    assert.match(html, /href="#response-usage-4">See response total/);
    assert.ok(html.includes(`href="/inspection/${worker.key}">Open subagent worker`));

    const child = render(InspectionPage, { props: { data: { inspection: { ...childView, stale: true } } } }).body;
    assert.match(child, /Inspection data may be stale/);
    assert.ok(child.includes(`href="/inspection/${session.key}"`));
    assert.match(child, /#.+?\.4\.0">Go to invoking tool call/);
    const card = render(MonitoringSessionCard, { props: {
        session, expanded: false, detail: undefined, calculations: new Map(), openExplanations: [], loading: false, transportFailed: false,
        onToggleActivity: () => {}, onToggleExplanation: () => {}
    } }).body;
    assert.match(card, /target="_blank" rel="noopener"[^>]*>Inspect conversation/);
    const source = render(InspectionSource, { props: {
        selectedSessionKey: session.key, reference: { sessionKey: session.key, revision: null, lineNumber: 1, blockIndex: null }
    } }).body;
    assert.match(source, /Source record unavailable[\s\S]*Refresh inspection/);
});

class PendingInspection
{
    resolve!: (snapshot: InspectionViewModel) => void;
    reject!: (error: Error) => void;
    readonly promise = new Promise<InspectionViewModel>((resolve, reject) =>
    {
        this.resolve = resolve;
        this.reject = reject;
    });
}

class TestVisibility extends EventTarget
{
    hidden = true;

    setHidden(hidden: boolean): void
    {
        this.hidden = hidden;
        this.dispatchEvent(new Event('visibilitychange'));
    }
}

test('inspection refresh pauses while hidden, retains stale data, and ignores late results after cancellation or selection change', async context =>
{
    const { view, childView } = await inspectionFixture();
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const page = new TestVisibility();
    const requests: { key: string; signal: AbortSignal; response: PendingInspection }[] = [];
    const published: { snapshot: InspectionViewModel; failed: boolean }[] = [];
    const fetch = (key: string, signal: AbortSignal): Promise<InspectionViewModel> =>
    {
        const response = new PendingInspection();
        requests.push({ key, signal, response });
        return response.promise;
    };
    const start = (initial: InspectionViewModel) => new InspectionRefreshController(
        page as unknown as Document, initial, fetch, state => published.push(state)
    );
    const parent = start(view);
    context.after(() => parent.dispose());

    context.mock.timers.tick(15000);
    assert.equal(requests.length, 0);
    page.setHidden(false);
    assert.equal(requests.length, 1);
    await parent.refresh();
    assert.equal(requests.length, 1);
    requests[0].response.reject(new Error('offline'));
    await Promise.resolve();
    assert.deepEqual(published.at(-1), { snapshot: view, failed: true });

    context.mock.timers.tick(4999);
    assert.equal(requests.length, 1);
    context.mock.timers.tick(1);
    requests[1].response.resolve({ ...view, stale: true });
    await Promise.resolve();
    assert.deepEqual(published.at(-1), { snapshot: view, failed: true });
    context.mock.timers.tick(5000);
    const fresh = { ...view, generation: view.generation + 1 };
    requests[2].response.resolve(fresh);
    await Promise.resolve();
    assert.deepEqual(published.at(-1), { snapshot: fresh, failed: false });

    context.mock.timers.tick(5000);
    page.setHidden(true);
    assert.ok(requests[3].signal.aborted);
    context.mock.timers.tick(10000);
    assert.equal(requests.length, 4);
    page.setHidden(false);
    assert.equal(requests.length, 5);
    const publishedCount = published.length;
    requests[3].response.resolve(view);
    await Promise.resolve();
    assert.equal(published.length, publishedCount);

    parent.dispose();
    assert.ok(requests[4].signal.aborted);
    const child = start(childView);
    context.after(() => child.dispose());
    requests[4].response.resolve(view);
    await Promise.resolve();
    assert.equal(published.length, publishedCount);
    context.mock.timers.tick(5000);
    assert.equal(requests[5].key, childView.selectedSessionKey);
    requests[5].response.resolve(childView);
    await Promise.resolve();
    assert.deepEqual(published.at(-1), { snapshot: childView, failed: false });
    child.dispose();
    page.setHidden(true);
    page.setHidden(false);
    context.mock.timers.tick(15000);
    assert.equal(requests.length, 6);
});
