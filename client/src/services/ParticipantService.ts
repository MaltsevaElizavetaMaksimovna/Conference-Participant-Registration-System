import type {
    CheckDuplicatesIn,
    DuplicatesOut,
    PageParticipantShort,
    ParticipantCard, ParticipantCreatedOut,
    ParticipantCreateIn,
    ParticipantStats,
    ParticipantUpdateIn
} from "~/models/api";
import type {AxiosResponse} from "axios";
import {adminApi} from "~/api";

export interface ParticipantListParams {
    q?: string;
    filter?: 'all' | 'registered' | 'not_registered' | 'flagged';
    sort?: 'name' | 'registered_at' | '-registered_at';
    limit?: number;
    offset?: number;
}

export type ParticipantListQuery = ParticipantListParams & {conference_id: number};

export class ParticipantService {
    static async list(params: ParticipantListQuery, signal?: AbortSignal): Promise<AxiosResponse<PageParticipantShort>> {
        return adminApi.get<PageParticipantShort>('/participants', {params, signal});
    }

    static async stats(conferenceId: number, signal?: AbortSignal): Promise<AxiosResponse<ParticipantStats>> {
        return adminApi.get<ParticipantStats>('/participants/stats', {
            params: {conference_id: conferenceId}, signal,
        });
    }

    static async getById(id: number): Promise<AxiosResponse<ParticipantCard>> {
        return adminApi.get<ParticipantCard>(`/participants/${id}`);
    }

    static async create(data: ParticipantCreateIn): Promise<AxiosResponse<ParticipantCreatedOut>> {
        return adminApi.post<ParticipantCreatedOut>('/participants', data);
    }

    static async update(id: number, data: ParticipantUpdateIn): Promise<AxiosResponse<ParticipantCard>> {
        return adminApi.patch<ParticipantCard>(`/participants/${id}`, data);
    }

    static async uploadPhoto(id: number, file: File): Promise<AxiosResponse<ParticipantCard>> {
        const body = new FormData();
        body.append('file', file);
        return adminApi.post<ParticipantCard>(`/participants/${id}/photo`, body);
    }

    static async checkDuplicates(data: CheckDuplicatesIn): Promise<AxiosResponse<DuplicatesOut>> {
        return adminApi.post<DuplicatesOut>('/participants/check-duplicates', data);
    }
}
