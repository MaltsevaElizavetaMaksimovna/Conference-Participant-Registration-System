export function formatConference(conference: {
    title?: string | null;
    date_from?: string | null;
    date_to?: string | null;
    time_from?: string | null;
    time_to?: string | null;
    venue?: string | null;
}): string {
    const parts: string[] = [];

    if (conference.date_from) {
        const from = conference.date_from.split('-').reverse().join('.');
        if (conference.date_to && conference.date_to !== conference.date_from) {
            const to = conference.date_to.split('-').reverse().join('.');
            parts.push(`${from} — ${to}`);
        } else {
            parts.push(from);
        }
    }

    if (conference.time_from && conference.time_to) {
        parts.push(`${conference.time_from.slice(0, 5)}–${conference.time_to.slice(0, 5)}`);
    }

    if (conference.venue) {
        parts.push(conference.venue);
    }

    if (parts.length === 0 && conference.title) {
        return conference.title;
    }

    return parts.join(' · ');
}