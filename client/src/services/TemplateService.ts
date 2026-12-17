import type { AxiosResponse } from "axios";
import { adminApi } from '~/api/adminApi';
import type {
    OverflowItem,
    PageTemplateOut,
    PrintJobRefOut,
    ResizeIn,
    TemplateFieldOut,
    TemplateIn,
    TemplateOut,
    TemplateSaveOut,
    TemplateTestPrintIn,
} from '~/models/api';

export class TemplateService {
    private static getConferencePath(id: number) {
        return `/admin/conferences/${id}`;
    }

    private static getTemplatePath(conferenceId: number, templateId: number) {
        return `${TemplateService.getConferencePath(conferenceId)}/templates/${templateId}`;
    }

    static async list(
        conferenceId: number,
        signal: AbortSignal,
        params?: { limit?: number; offset?: number }
    ): Promise<AxiosResponse<PageTemplateOut>> {
        return adminApi.get<PageTemplateOut>(
            `${TemplateService.getConferencePath(conferenceId)}/templates`,
            { signal, params }
        );
    }

    static async delete(conferenceId: number, templateId: number): Promise<AxiosResponse<void>> {
        return adminApi.delete<void>(`/admin/conferences/${conferenceId}/templates/${templateId}`);
    }

    static async fields(
        conferenceId: number,
        signal: AbortSignal
    ): Promise<AxiosResponse<TemplateFieldOut[]>> {
        return adminApi.get<TemplateFieldOut[]>(
            `${TemplateService.getConferencePath(conferenceId)}/template-fields`,
            { signal }
        );
    }

    static async create(
        conferenceId: number,
        input: TemplateIn
    ): Promise<AxiosResponse<TemplateOut>> {
        return adminApi.post<TemplateOut>(
            `${TemplateService.getConferencePath(conferenceId)}/templates`,
            input
        );
    }

    static async save(
        template: TemplateOut,
        input: TemplateIn
    ): Promise<AxiosResponse<TemplateSaveOut>> {
        return adminApi.put<TemplateSaveOut>(
            TemplateService.getTemplatePath(template.conference_id, template.id),
            input
        );
    }

    static async copy(
        template: TemplateOut,
        targetId: number
    ): Promise<AxiosResponse<TemplateOut>> {
        const path = `${TemplateService.getTemplatePath(template.conference_id, template.id)}/copy-to/${targetId}`;
        return adminApi.post<TemplateOut>(path);
    }

    static async resize(
        template: TemplateOut,
        input: ResizeIn
    ): Promise<AxiosResponse<TemplateOut>> {
        return adminApi.post<TemplateOut>(
            `${TemplateService.getTemplatePath(template.conference_id, template.id)}/resize`,
            input
        );
    }

    static async overflow(
        template: TemplateOut,
        signal: AbortSignal
    ): Promise<AxiosResponse<{ items: OverflowItem[] }>> {
        return adminApi.get<{ items: OverflowItem[] }>(
            `${TemplateService.getTemplatePath(template.conference_id, template.id)}/overflow`,
            { signal }
        );
    }

    static previewUrl(template: TemplateOut, participantId: number | null): string {
        const params = new URLSearchParams({ version: String(template.version) });
        if (participantId !== null) {
            params.set('participant_id', String(participantId));
        }
        return `/api${TemplateService.getTemplatePath(template.conference_id, template.id)}/preview.png?${params}`;
    }

    static async testPrint(
        template: TemplateOut,
        input: TemplateTestPrintIn
    ): Promise<AxiosResponse<PrintJobRefOut>> {
        return adminApi.post<PrintJobRefOut>(
            `${TemplateService.getTemplatePath(template.conference_id, template.id)}/test-print`,
            input
        );
    }

    static async downloadPhotocraft(
        template: TemplateOut
    ): Promise<{ blob: Blob; filename: string }> {
        const response = await adminApi.get<Blob>(
            `${TemplateService.getTemplatePath(template.conference_id, template.id)}/photocraft`,
            { responseType: 'blob', headers: { Accept: '*/*' }, timeout: 60_000 }
        );
        const disposition = String(response.headers['content-disposition'] ?? '');
        const match = /filename="?([^";]+)"?/i.exec(disposition);
        return {
            blob: response.data,
            filename: match?.[1] || `regsys-template-${template.id}.ora`,
        };
    }

    static async applyPhotocraft(
        template: TemplateOut,
        file: File
    ): Promise<AxiosResponse<TemplateSaveOut>> {
        const body = new FormData();
        body.append('file', file);
        return adminApi.post<TemplateSaveOut>(
            `${TemplateService.getTemplatePath(template.conference_id, template.id)}/photocraft`,
            body,
            { timeout: 120_000 }
        );
    }
}
