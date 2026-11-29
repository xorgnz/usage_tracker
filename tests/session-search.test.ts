import assert from 'node:assert/strict';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { SearchActivityKind as Kind, type SessionSearchViewModel } from '../src/lib/search/SessionSearchViewModel';
import { ApplicationConfig } from '../src/lib/server/config/ApplicationConfig';
import { MonitoringCoordinator } from '../src/lib/server/monitoring/MonitoringCoordinator';
import { SessionSearchService } from '../src/lib/server/search/SessionSearchService';
import { SessionDiscoveryStatus } from '../src/lib/sessions/SessionDiscoveryViewModel';
import { ConversationFixture as C } from './support/ConversationFixture';
import { SessionFixture } from './support/SessionFixture';

const searchModule = '../src/routes/monitoring/search/+server.ts';
const inspectionModule = '../src/routes/inspection/[sessionKey]/+page.server.ts';
const { POST }: { POST: (event: { request: Request }) => Promise<Response> } = await import(searchModule);
const { load }: { load: (event: { params: { sessionKey: string }; url: URL; setHeaders: () => void }) => Promise<{ searchTargetUnavailable: boolean }> }
    = await import(inspectionModule);

function submit(body: unknown): Promise<Response>
{
    const request = new Request('http://localhost/monitoring/search', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    return POST({ request });
}

test('search applies literal text and all filters to the same activity, with inclusive UTC dates', async context =>
{
    const fixture = await SessionFixture.create();
    context.after(() => fixture.dispose());
    const assistant = C.assistant([
        C.text('a'.repeat(75) + ' Literal [X]+ needle ' + 'b'.repeat(200)),
        { type: 'thinking', thinking: 'isolated reasoning' },
        { ...C.call(), input: { query: 'nested tool argument' } }
    ], '2026-01-02T23:59:59.999Z');
    await fixture.write('project', 'session.jsonl', C.jsonl([
        C.user('2026-01-02T00:00:00.000Z'),
        assistant,
        C.result('call', null, '2026-01-03T00:00:00.000Z'),
        C.assistant([C.text('literal [X]+ needle')], '2026-01-03T00:00:00.000Z', 'end_turn', 'next'),
        { type: 'system', subtype: 'local_command', content: 'system marker', timestamp: '2026-01-02T12:00:00Z' },
        { type: 'future', payload: { value: 'raw marker [X]+' } }
    ]));
    const search = new SessionSearchService(new MonitoringCoordinator(fixture.root));
    const criteria = { query: '[x]+', fromDate: '2026-01-02', throughDate: '2026-01-02', model: 'synthetic-model', kind: Kind.AssistantMessage };
    const result = await search.search(criteria);
    assert.equal(result.groups.length, 1);
    assert.equal(result.groups[0].hits.length, 1);
    const hit = result.groups[0].hits[0];
    assert.equal(hit.timestamp, '2026-01-02T23:59:59.999Z');
    assert.ok(hit.snippet);
    assert.ok(hit.snippet.includes('[X]+'));
    assert.ok(hit.snippet.length <= 160 && hit.snippet.startsWith('\u2026') && hit.snippet.endsWith('\u2026'));
    assert.equal((await search.search({ ...criteria, kind: Kind.ToolCall })).groups.length, 0);
    assert.equal((await search.search({ query: 'system marker', model: 'synthetic-model' })).groups.length, 0);

    const filtersOnly = await search.search({ ...criteria, query: '', kind: Kind.UserMessage, model: undefined });
    assert.equal(filtersOnly.groups[0].hits[0].timestamp, '2026-01-02T00:00:00.000Z');
    assert.equal(filtersOnly.groups[0].hits[0].model, null);
    assert.equal(filtersOnly.groups[0].hits[0].snippet, null);
    const raw = await search.search({ query: 'raw marker' });
    assert.equal(raw.groups[0].hits[0].kind, Kind.Unknown);
    assert.equal(raw.groups[0].hits[0].timestamp, null);
    assert.equal(raw.groups[0].hits[0].model, null);
    assert.equal((await search.search({ query: 'raw marker', throughDate: '2026-01-02' })).groups.length, 0);
    for (const [query, kind] of [
        ['isolated reasoning', Kind.Thinking],
        ['nested tool argument', Kind.ToolCall],
        [C.secret, Kind.ToolResult],
        ['system marker', Kind.SystemEvent]
    ] as const)
    {
        const found = await search.search({ query, kind });
        assert.equal(found.groups[0].hits.length, 1);
        assert.equal(found.groups[0].hits[0].kind, kind);
    }
});

test('a submission uses one coherent snapshot and groups parent and worker hits within the configured source', async context =>
{
    const fixture = await SessionFixture.create();
    const unrelated = await SessionFixture.create();
    context.after(async () => { await fixture.dispose(); await unrelated.dispose(); });
    const user = { ...C.user(), cwd: '/work/demo' };
    const path = await fixture.write('demo', 'same.jsonl', C.jsonl([user]));
    await fixture.write('demo', 'same/subagents/agent-worker.jsonl', C.jsonl([user]));
    await fixture.write('other', 'same.jsonl', C.jsonl([{ ...user, cwd: '/work/other' }]));
    await unrelated.write('demo', 'same.jsonl', C.jsonl([user, user]));

    const coordinator = new MonitoringCoordinator(fixture.root);
    let refreshes = 0;
    const service = new SessionSearchService({
        sourceDirectory: fixture.root,
        refresh: async () =>
        {
            const snapshot = await coordinator.refresh();
            if (++refreshes === 1) await appendFile(path, C.jsonl([C.assistant([C.text('new match')])]));
            return snapshot;
        }
    });
    const first = await service.search({ query: 'new match' });
    assert.equal(refreshes, 1);
    assert.deepEqual([first.status, first.groups.length], [SessionDiscoveryStatus.Complete, 0]);

    const second = await service.search({ query: 'new match' });
    assert.equal(refreshes, 2);
    assert.ok(second.generation > first.generation);
    assert.equal(second.groups[0].hits.length, 1);
    assert.equal(first.groups.length, 0);

    const grouped = await service.search({ query: C.secret, project: '/work/demo' });
    const parent = grouped.groups.find(group => group.agentId === null);
    const worker = grouped.groups.find(group => group.agentId === 'worker');
    assert.equal(grouped.groups.length, 2);
    assert.ok(parent && worker);
    assert.equal(worker.parentKey, parent.sessionKey);
    assert.notEqual(worker.sessionKey, parent.sessionKey);
    assert.equal(worker.hits.length, 1);
    assert.equal(parent.hits.length, 1);
    assert.equal(parent.project, 'demo');
});

test('the search route validates criteria and returns short, revision-bound results with coverage status', async context =>
{
    for (const invalid of [
        undefined, [], {}, { query: 5 }, { query: 'x'.repeat(4097) }, { kind: 'missing' },
        { fromDate: '2026-02-29' }, { fromDate: '2026-01-03', throughDate: '2026-01-02' }
    ])
    {
        await assert.rejects(() => submit(invalid), { status: 400 });
    }
    const fixture = await SessionFixture.create();
    context.after(() => fixture.dispose());
    await writeFile(join(fixture.root, '.env'), 'CLAUDE_DIRECTORY=.\n');
    const configuration = await ApplicationConfig.load(fixture.root);
    context.mock.method(ApplicationConfig, 'load', async () => configuration);
    const raw = { type: 'future', marker: 'raw-only-find', unshared: 'z'.repeat(280) + 'RAW_END_SENTINEL' };
    const path = await fixture.write('project', 'session.jsonl', C.jsonl([{ ...C.user(), cwd: '/work/demo' }, raw]));
    const response = await submit({ query: '  RAW-ONLY-FIND  ', project: '/work/demo' });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const payload = await response.text();
    for (const excluded of [C.secret, 'RAW_END_SENTINEL', '/work/demo', JSON.stringify(path).slice(1, -1)])
    {
        assert.ok(!payload.includes(excluded));
    }
    const result = JSON.parse(payload) as SessionSearchViewModel;
    const group = result.groups[0];
    const hit = group.hits[0];
    assert.ok(hit.href && hit.inspection?.revision);
    assert.equal(hit.kind, Kind.Unknown);
    const url = new URL(hit.href, 'http://localhost');
    assert.equal(url.pathname, '/inspection/' + group.sessionKey);
    assert.equal(url.hash.slice(1), hit.inspection.activityId);
    assert.equal(url.searchParams.get('revision'), hit.inspection.revision);
    const event = { params: { sessionKey: group.sessionKey }, url, setHeaders: () => {} };
    assert.equal((await load(event)).searchTargetUnavailable, false);

    await appendFile(path, '{"type":"future"');
    assert.equal((await load(event)).searchTargetUnavailable, true);
    const partial = await (await submit({ query: 'no match' })).json() as SessionSearchViewModel;
    assert.deepEqual([partial.status, partial.groups], [SessionDiscoveryStatus.Partial, []]);

    await fixture.remove(join(fixture.root, 'projects'));
    const failed = await (await submit({ query: 'no match' })).json() as SessionSearchViewModel;
    assert.deepEqual([failed.status, failed.groups], [SessionDiscoveryStatus.Failed, []]);
});
