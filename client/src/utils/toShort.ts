import type { ConferenceOut, ConferenceShort } from "~/models/api";

export function toShort(conf: ConferenceOut): ConferenceShort {
    return {
        id: conf.id,
        title: conf.title,
        date_from: conf.date_from,
        date_to: conf.date_to,
        time_from: conf.time_from ?? null,
        time_to: conf.time_to ?? null,
        venue: conf.venue ?? null,
        is_active: conf.is_active,
        participants_total: conf.participants_total,
    };
}