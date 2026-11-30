import {adminApi} from "~/api/adminApi";
import type {
    ActiveConferenceOut,
    ConferenceIn,
    ConferenceOut,
    ConferencePairingCodeOut,
    ConferenceShort,
    PageConferenceOut,
} from "~/models/api";
import type {AxiosResponse} from "axios";


export default class ConferenceService {
    static async getActive(): Promise<AxiosResponse<ActiveConferenceOut | null>> {
        return adminApi.get<ActiveConferenceOut | null>('/conferences/active');
    }

    /** Все конференции для выбора рабочей в шапке панели (любой сотрудник). */
    static async staffList(signal?: AbortSignal): Promise<AxiosResponse<ConferenceShort[]>> {
        return adminApi.get<ConferenceShort[]>('/conferences', {signal});
    }

    static async list(limit = 50, offset = 0, signal?: AbortSignal): Promise<AxiosResponse<PageConferenceOut>> {
        return adminApi.get<PageConferenceOut>('/admin/conferences', {
            params: {limit, offset}, signal,
        });
    }

    static async getById(id: number, signal?: AbortSignal): Promise<AxiosResponse<ConferenceOut>> {
        return adminApi.get<ConferenceOut>(`/admin/conferences/${id}`, {signal});
    }

    static async create(data: ConferenceIn): Promise<AxiosResponse<ConferenceOut>> {
        return adminApi.post<ConferenceOut>('/admin/conferences', data);
    }

    static async update(id: number, data: ConferenceIn): Promise<AxiosResponse<ConferenceOut>> {
        return adminApi.put<ConferenceOut>(`/admin/conferences/${id}`, data);
    }

    static async activate(id: number): Promise<AxiosResponse<ConferenceOut>> {
        return adminApi.post<ConferenceOut>(`/admin/conferences/${id}/activate`);
    }

    /** Новый код подключения терминалов; предыдущий сразу перестаёт работать. */
    static async issuePairingCode(id: number): Promise<AxiosResponse<ConferencePairingCodeOut>> {
        return adminApi.post<ConferencePairingCodeOut>(`/admin/conferences/${id}/pairing-code`);
    }
}
