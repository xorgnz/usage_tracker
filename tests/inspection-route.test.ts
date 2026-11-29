import assert from 'node:assert/strict';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import type { InspectionSourceReference, InspectionViewModel } from '../src/lib/inspection/InspectionViewModel';
import type { MonitoringResponseViewModel } from '../src/lib/monitoring/MonitoringViewModel';
import { ApplicationConfig } from '../src/lib/server/config/ApplicationConfig';
import { ConversationFixture as C } from './support/ConversationFixture';
import { SessionFixture } from './support/SessionFixture';

interface InspectionEvent
{
    params: { sessionKey: string };
    setHeaders: (headers: Record<string, string>) => void;
}

const monitoringModule = '../src/routes/+page.server.ts';
const monitoringRefreshModule = '../src/routes/monitoring/refresh/+server.ts';
const inspectionModule = '../src/routes/inspection/[sessionKey]/+page.server.ts';
const refreshModule = '../src/routes/inspection/[sessionKey]/refresh/+server.ts';
const sourceModule = '../src/routes/inspection/[sessionKey]/source/+server.ts';
const { load: monitoring }: { load: () => Promise<{ monitoring: MonitoringResponseViewModel }> } = await import(monitoringModule);
const { POST }: { POST: (event: { request: Request }) => Promise<Response> } = await import(monitoringRefreshModule);
const { load }: { load: (event: InspectionEvent) => Promise<{ inspection: InspectionViewModel }> } = await import(inspectionModule);
const { GET: refresh }: { GET: (event: InspectionEvent) => Promise<Response> } = await import(refreshModule);
const { GET: source }: { GET: (event: InspectionEvent & { url: URL }) => Promise<Response> } = await import(sourceModule);

function selection(sessionKey: string): InspectionEvent
{
    return { params: { sessionKey }, setHeaders: headers => assert.equal(headers['cache-control'], 'no-store') };
}

function readSource(sessionKey: string, reference: InspectionSourceReference): Promise<Response>
{
    const url = new URL('http://localhost/inspection/source');
    for (const [key, value] of Object.entries(reference))
    {
        if (value !== null) url.searchParams.set(key, String(value));
    }
    return source({ ...selection(sessionKey), url });
}

test('inspection handlers share a publication and resolve only current, same-family source records', async context =>
{
    const fixture = await SessionFixture.create();
    context.after(() => fixture.dispose());
    await writeFile(join(fixture.root, '.env'), 'CLAUDE_DIRECTORY=.\n');
    const configuration = await ApplicationConfig.load(fixture.root);
    context.mock.method(ApplicationConfig, 'load', async () => configuration);

    const raw = ' { "type":"future", "extension":"RAW_RECORD_SENTINEL", "value": 999999999999999999999 } ';
    const parentPath = await fixture.write('project', 'parent.jsonl', C.jsonl([C.user(), C.assistant()]) + raw + '\n');
    await fixture.write('project', 'parent/subagents/agent-child.jsonl', C.jsonl([C.user()]));
    await fixture.write('other', 'other.jsonl', C.jsonl([C.user()]));

    const { monitoring: overview } = await monitoring();
    const parent = overview.sessions.find(row => row.sessionId === 'parent' && row.agentId === null);
    const child = overview.sessions.find(row => row.agentId === 'child');
    const other = overview.sessions.find(row => row.sessionId === 'other');
    assert.ok(parent && child && other);

    const { inspection: initial } = await load(selection(parent.key));
    const activities = (view: InspectionViewModel, key: string) => view.conversations.find(row => row.sessionKey === key)!.turns[0].activities;
    const original = activities(initial, parent.key);
    const captured = original[2].source;
    const childSource = activities(initial, child.key)[0].source;
    assert.equal(initial.conversations.length, 2);
    assert.ok(captured.revision);
    assert.ok(!JSON.stringify(initial).includes('RAW_RECORD_SENTINEL'));
    assert.ok(!JSON.stringify(initial).includes(JSON.stringify(parentPath).slice(1, -1)));
    const retrieved = await readSource(parent.key, captured);
    assert.equal(retrieved.headers.get('cache-control'), 'no-store');
    assert.equal(await retrieved.text(), raw);
    assert.deepEqual(await (await readSource(parent.key, childSource)).json(), C.user());
    assert.deepEqual(await (await readSource(parent.key, original[1].source)).json(), C.assistant());
    await assert.rejects(() => readSource(parent.key, { ...original[1].source, blockIndex: 900 }), { status: 404 });
    await assert.rejects(() => readSource(other.key, captured), { status: 404 });
    await assert.rejects(() => readSource(parent.key, { ...captured, lineNumber: -1 }), { status: 400 });

    await appendFile(parentPath, C.jsonl([C.assistant([C.text('appended')], C.late)]));
    await assert.rejects(() => readSource(parent.key, captured), { status: 409 });
    const response = await refresh(selection(parent.key));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const payload = await response.text();
    const updated = JSON.parse(payload) as InspectionViewModel;
    const current = activities(updated, parent.key);
    assert.ok(updated.generation > initial.generation);
    assert.ok(!payload.includes('RAW_RECORD_SENTINEL'));
    assert.ok(!payload.includes(JSON.stringify(parentPath).slice(1, -1)));
    assert.equal(current[2].id, original[2].id);
    assert.notEqual(current[2].source.revision, captured.revision);
    assert.ok(current.every(activity => activity.source.revision === current[2].source.revision));
    assert.equal(await (await readSource(parent.key, current[2].source)).text(), raw);
    assert.equal(activities(updated, child.key)[0].source.revision, childSource.revision);

    const request = new Request('http://localhost/monitoring/refresh', {
        method: 'POST', body: JSON.stringify({ expandedSessionKeys: [parent.key], explanationIds: [] })
    });
    for (const body of [JSON.stringify(overview), await (await POST({ request })).text()])
    {
        assert.ok(!body.includes('RAW_RECORD_SENTINEL'));
        assert.ok(!body.includes(C.secret));
        assert.ok(!body.includes('revision'));
    }

    await assert.rejects(() => load(selection('invalid')), { status: 400 });
    await fixture.remove(parentPath);
    await assert.rejects(() => refresh(selection(parent.key)), { status: 404 });
    await fixture.remove(join(fixture.root, 'projects'));
    await assert.rejects(() => refresh(selection(parent.key)), { status: 503 });
});
