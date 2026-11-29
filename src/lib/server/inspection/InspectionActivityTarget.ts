import type { InspectionViewModel } from '../../inspection/InspectionViewModel';

/** Resolve a search hit only against the record revision it was produced from. */
export function hasInspectionActivity(view: InspectionViewModel, activityId: string, revision: string | null): boolean
{
    if (revision === null) return false;

    const selected = view.conversations.find(member => member.sessionKey === view.selectedSessionKey);
    if (selected === undefined) return false;

    const matches = (activity: (typeof selected.leadingActivities)[number]) =>
        activity.id === activityId && activity.source.revision === revision;
    return selected.leadingActivities.some(matches) || selected.turns.some(turn =>
        (turn.id === activityId && turn.initiatingMessage.revision === revision) || turn.activities.some(matches)
    );
}
