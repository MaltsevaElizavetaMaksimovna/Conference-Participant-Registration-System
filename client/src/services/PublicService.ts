import axios, { type AxiosResponse } from 'axios';
import type { ProfileActive, ProfileRevoked } from '~/models/api';
import { BASE_URL } from '~/api/config';

export interface ConferenceSignupInfo {
    title: string;
    date_from: string;
    date_to: string;
    venue: string | null;
    consent_text: string;
    consent_revision: string;
}

export interface SignupInvitation {
    qr_png_base64: string;
    mail_status: 'pending' | 'accepted' | 'failed' | 'skipped';
    photo_upload_token: string;
}

export interface SignupPayload {
    last_name: string;
    first_name: string;
    middle_name: string | null;
    organization: string | null;
    position: string | null;
    last_name_en: string | null;
    first_name_en: string | null;
    middle_name_en: string | null;
    organization_en: string | null;
    position_en: string | null;
    email: string;
    consent: boolean;
    consent_revision: string;
    request_id?: string;
}

export class PublicService {
    static async getProfile(token: string): Promise<AxiosResponse<ProfileActive | ProfileRevoked>> {
        return axios.get<ProfileActive | ProfileRevoked>(`${BASE_URL}/public/profile/${token}`);
    }

    static async getSignupInfo(conferenceId: string) {
        const response = await axios.get<ConferenceSignupInfo>(`${BASE_URL}/public/signup/${conferenceId}`);
        return response.data;
    }

    static async submitSignup(conferenceId: string, data: SignupPayload) {
        const response = await axios.post<SignupInvitation>(`${BASE_URL}/public/signup/${conferenceId}`, data);
        return response.data;
    }

    static async uploadSignupPhoto(conferenceId: string, token: string, file: File) {
        const body = new FormData();
        body.append('file', file);
        const response = await axios.post(
            `${BASE_URL}/public/signup/${conferenceId}/photo`,
            body,
            { headers: { 'X-Signup-Token': token } },
        );
        return response.data;
    }
}
