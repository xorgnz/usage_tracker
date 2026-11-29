import type { InspectionUsageViewModel } from '../../inspection/InspectionViewModel';
import type { MonitoringAmountViewModel, MonitoringCalculationUnit, MonitoringCalculationViewModel, MonitoringTokenCategory, MonitoringUsageViewModel }
    from '../../monitoring/MonitoringViewModel';
import type { ConversationSource } from '../conversations/ConversationSource';
import { monitoringBrowserKey } from '../monitoring/MonitoringBrowserKey';
import { MonitoringCalculationProjection } from '../monitoring/MonitoringCalculationProjection';
import type { MonitoringSessionState, MonitoringSnapshot } from '../monitoring/MonitoringSnapshot';
import type { CalculationEvaluation } from '../usage/UsageCalculation';
import { UsageLevel, UsageScope } from '../usage/UsageContribution';

export class InspectionUsageProjection
{
    project(snapshot: MonitoringSnapshot, selected: MonitoringSessionState): InspectionUsageViewModel | null
    {
        const family = snapshot.families.find(candidate => candidate.memberKeys.includes(selected.identity.key));
        const estimate = family?.estimation;
        if (!family || !estimate) return null;

        const members = snapshot.sessions.filter(member => family.memberKeys.includes(member.identity.key));
        const retained = new Map(estimate.source.conversations.map(entry => [entry.file.path, entry.parsed?.conversation.records]));
        // A recovered file and a cached estimate can represent different publications after an estimation failure.
        if (members.some(member => member.conversation?.parsed?.conversation.records !== retained.get(member.file.path))) return null;

        const fileKeys = new Map(members.map(member => [member.file.path, monitoringBrowserKey(member.identity.key)]));
        const path = selected.file.path;
        const calculations: MonitoringCalculationViewModel[] = [];
        const turns: Record<number, MonitoringUsageViewModel> = {};
        const responses: InspectionUsageViewModel['responses'][number][] = [];
        const substeps: Record<string, MonitoringUsageViewModel> = {};
        const sharedResponses: Record<string, number> = {};
        let own: MonitoringUsageViewModel | null = null;
        let combined: MonitoringUsageViewModel | null = null;

        const observations = new Map<number, number[]>();
        for (const contribution of estimate.accounting.contributions)
        {
            const { attribution, observations: sources } = contribution;
            if (attribution.level !== UsageLevel.Response || attribution.conversation.filePath !== path || !attribution.source) continue;
            observations.set(attribution.source.lineNumber, sources.map(source => source.lineNumber));
        }
        for (const allocation of estimate.accounting.allocations)
        {
            const response = allocation.total.attribution.source;
            if (allocation.substep.conversation.filePath === path && response)
            {
                sharedResponses[this.location(allocation.substep)] = response.lineNumber;
            }
        }

        for (const group of estimate.costs)
        {
            const { conversation, level, scope, source } = group.attribution;
            if (conversation.filePath !== path || (scope === UsageScope.IncludingSubagents && members.length < 2)) continue;
            const id = `${level}.${scope}.${source ? this.location(source) : 'session'}`;
            const amount = (name: string, evaluation: CalculationEvaluation): MonitoringAmountViewModel =>
            {
                const explanationId = `${id}.${name}`;
                calculations.push(new MonitoringCalculationProjection(fileKeys, group.terms).project(explanationId, evaluation));
                return {
                    explanationId, knownSubtotal: evaluation.knownSubtotal, unit: evaluation.calculation.unit as string as MonitoringCalculationUnit,
                    unresolvedTermCount: evaluation.unresolvedTerms.length
                };
            };
            const usage: MonitoringUsageViewModel = {
                cost: amount('cost', group.evaluation),
                categories: group.categories.map(category => ({
                    category: category.category as string as MonitoringTokenCategory,
                    tokens: amount(`${category.category}-tokens`, category.tokens),
                    cost: amount(`${category.category}-cost`, category.evaluation)
                }))
            };
            if (level === UsageLevel.Session)
            {
                if (scope === UsageScope.Own) own = usage;
                else combined = usage;
            }
            else if (source && level === UsageLevel.Turn) turns[source.lineNumber] = usage;
            else if (source && level === UsageLevel.Response)
            {
                responses.push({ line: source.lineNumber, observationLines: observations.get(source.lineNumber) ?? [source.lineNumber], usage });
            }
            else if (source && level === UsageLevel.Substep) substeps[this.location(source)] = usage;
        }

        return { own, combined, turns, responses, substeps, sharedResponses, calculations };
    }

    private location(source: ConversationSource): string
    {
        return `${source.lineNumber}.${source.blockIndex ?? 'record'}`;
    }
}
