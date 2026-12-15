import { adminApi } from '~/api/adminApi';
import type {
    TerminalIn,
    TerminalOut,
    TerminalTokenOut,
    PrinterIn,
    PrinterAdminOut,
    PrinterTokenOut,
    UserCreateIn,
    UserUpdateIn,
    UserOut,
    RoleIn,
    RoleOut,
    PermissionOut, PageTerminalOut, PagePrinterAdminOut, PageUserOut, PageRoleOut,
    PrinterPairingCodeOut, TerminalPairingAdminOut, TerminalPairingApproveIn
} from '~/models/api';
import type { AxiosResponse } from 'axios';

export interface SignupSettings {
    enabled: boolean;
    consent_text: string | null;
}

export class AdminService {
    static async listTerminals(): Promise<AxiosResponse<PageTerminalOut>> {
        return adminApi.get<PageTerminalOut>('/admin/terminals');
    }

    static async createTerminal(data: TerminalIn): Promise<AxiosResponse<TerminalOut>> {
        return adminApi.post<TerminalOut>('/admin/terminals', data);
    }

    static async updateTerminal(id: number, data: TerminalIn): Promise<AxiosResponse<TerminalOut>> {
        return adminApi.put<TerminalOut>(`/admin/terminals/${id}`, data);
    }

    static async issueTerminalToken(id: number): Promise<AxiosResponse<TerminalTokenOut>> {
        return adminApi.post<TerminalTokenOut>(`/admin/terminals/${id}/token`, undefined, { 'axios-retry': { retries: 0 } });
    }

    static async listPrinters(): Promise<AxiosResponse<PagePrinterAdminOut>> {
        return adminApi.get<PagePrinterAdminOut>('/admin/printers');
    }

    static async createPrinter(data: PrinterIn): Promise<AxiosResponse<PrinterAdminOut>> {
        return adminApi.post<PrinterAdminOut>('/admin/printers', data);
    }

    static async updatePrinter(id: number, data: PrinterIn): Promise<AxiosResponse<PrinterAdminOut>> {
        return adminApi.put<PrinterAdminOut>(`/admin/printers/${id}`, data);
    }

    static async issuePrinterToken(id: number): Promise<AxiosResponse<PrinterTokenOut>> {
        return adminApi.post<PrinterTokenOut>(`/admin/printers/${id}/token`, undefined, { 'axios-retry': { retries: 0 } });
    }

    static async issuePrinterPairingCode(id: number): Promise<AxiosResponse<PrinterPairingCodeOut>> {
        return adminApi.post<PrinterPairingCodeOut>(`/admin/printers/${id}/pairing-code`);
    }

    static async listTerminalPairings(
        conferenceId: number | null, status?: string,
    ): Promise<AxiosResponse<TerminalPairingAdminOut[]>> {
        const params: { limit: number; status?: string; conference_id?: number } = { limit: 50 };
        if (conferenceId !== null) params.conference_id = conferenceId;
        if (status) params.status = status;
        return adminApi.get<TerminalPairingAdminOut[]>('/admin/terminal-pairings', { params });
    }

    static async approveTerminalPairing(
        pairingId: number, data: TerminalPairingApproveIn,
    ): Promise<AxiosResponse<TerminalPairingAdminOut>> {
        return adminApi.post<TerminalPairingAdminOut>(
            `/admin/terminal-pairings/${pairingId}/approve`, data, { 'axios-retry': { retries: 0 } },
        );
    }

    static async rejectTerminalPairing(pairingId: number): Promise<AxiosResponse<void>> {
        return adminApi.post<void>(`/admin/terminal-pairings/${pairingId}/reject`);
    }

    static async listUsers(): Promise<AxiosResponse<PageUserOut>> {
        return adminApi.get<PageUserOut>('/admin/users');
    }

    static async createUser(data: UserCreateIn): Promise<AxiosResponse<UserOut>> {
        return adminApi.post<UserOut>('/admin/users', data);
    }

    static async updateUser(id: number, data: UserUpdateIn): Promise<AxiosResponse<UserOut>> {
        return adminApi.put<UserOut>(`/admin/users/${id}`, data);
    }

    static async blockUser(id: number): Promise<AxiosResponse<UserOut>> {
        return adminApi.post<UserOut>(`/admin/users/${id}/block`);
    }

    static async unblockUser(id: number): Promise<AxiosResponse<UserOut>> {
        return adminApi.post<UserOut>(`/admin/users/${id}/unblock`);
    }

    static async listRoles(): Promise<AxiosResponse<PageRoleOut>> {
        return adminApi.get<PageRoleOut>('/admin/roles');
    }

    static async createRole(data: RoleIn): Promise<AxiosResponse<RoleOut>> {
        return adminApi.post<RoleOut>('/admin/roles', data);
    }

    static async updateRole(id: number, data: RoleIn): Promise<AxiosResponse<RoleOut>> {
        return adminApi.put<RoleOut>(`/admin/roles/${id}`, data);
    }

    static async deleteRole(id: number): Promise<AxiosResponse<void>> {
        return adminApi.delete<void>(`/admin/roles/${id}`);
    }

    static async listPermissions(): Promise<AxiosResponse<PermissionOut[]>> {
        return adminApi.get<PermissionOut[]>('/admin/permissions');
    }

    static async getSignupSettings(conferenceId: number): Promise<AxiosResponse<SignupSettings>> {
        return adminApi.get<SignupSettings>(`/admin/conferences/${conferenceId}/signup`);
    }

    static async saveSignupSettings(
        conferenceId: number,
        data: { enabled: boolean; consent_text?: string }
    ): Promise<AxiosResponse<SignupSettings>> {
        return adminApi.put<SignupSettings>(`/admin/conferences/${conferenceId}/signup`, data);
    }

    static async deleteTerminal(id: number): Promise<AxiosResponse<void>> {
        return adminApi.delete<void>(`/admin/terminals/${id}`);
    }

    static async deletePrinter(id: number): Promise<AxiosResponse<void>> {
        return adminApi.delete<void>(`/admin/printers/${id}`);
    }

    static async deleteUser(id: number): Promise<AxiosResponse<void>> {
        return adminApi.delete<void>(`/admin/users/${id}`);
    }
}
