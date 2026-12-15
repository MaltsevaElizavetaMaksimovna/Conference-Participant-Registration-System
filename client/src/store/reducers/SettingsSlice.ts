import { createAsyncThunk, createSlice, isAnyOf } from '@reduxjs/toolkit';
import { parseError } from '~/utils/ParseError';
import type {
    TerminalOut,
    PrinterAdminOut,
    RoleOut,
    UserOut,
    PermissionOut,
    TerminalIn,
    TerminalTokenOut, PrinterIn, UserCreateIn, RoleIn,
    TerminalPairingAdminOut, TerminalPairingApproveIn,
    PrinterTokenOut,
} from '~/models/api';
import { AdminService, type SignupSettings } from "~/services/AdminService";
import ConferenceService from "~/services/ConferenceService";
import type { Errors } from "~/models/Errors";

interface SettingsState {
    terminals: TerminalOut[];
    printers: PrinterAdminOut[];
    users: UserOut[];
    roles: RoleOut[];
    permissions: PermissionOut[];

    pairings: TerminalPairingAdminOut[];
    pairingsStatus: 'idle' | 'loading' | 'success' | 'error';
    pairingsError: Errors | null;

    signupSettings: SignupSettings | null;
    signupSettingsStatus: 'idle' | 'loading' | 'success' | 'error';
    signupSettingsError: Errors | null;

    status: 'idle' | 'loading' | 'success' | 'error';
    actionStatus: 'idle' | 'loading' | 'success' | 'error';
    error: Errors | null;

    lastIssuedToken: string | null;
    conferenceCode: { conferenceId: number; code: string } | null;
    printerCode: { printerId: number; code: string; expiresAt: string } | null;
}

const initialState: SettingsState = {
    terminals: [],
    printers: [],
    users: [],
    roles: [],
    permissions: [],

    pairings: [],
    pairingsStatus: 'idle',
    pairingsError: null,

    signupSettings: null,
    signupSettingsStatus: 'idle',
    signupSettingsError: null,

    status: 'idle',
    actionStatus: 'idle',
    error: null,

    lastIssuedToken: null,
    conferenceCode: null,
    printerCode: null,
};

export const fetchTerminals = createAsyncThunk(
    'settings/fetchTerminals',
    async (_, { rejectWithValue }) => {
        try {
            const res = await AdminService.listTerminals();
            return res.data.items;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const deleteTerminal = createAsyncThunk<number, number, { rejectValue: Errors }>(
    'settings/deleteTerminal',
    async (id, { rejectWithValue, dispatch }) => {
        try {
            await AdminService.deleteTerminal(id);
            dispatch(fetchTerminals())
            return id;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const deletePrinter = createAsyncThunk<number, number, { rejectValue: Errors }>(
    'settings/deletePrinter',
    async (id, { rejectWithValue, dispatch }) => {
        try {
            await AdminService.deletePrinter(id);
            dispatch(fetchPrinters())
            return id;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const deleteUser = createAsyncThunk<number, number, { rejectValue: Errors }>(
    'settings/deleteUser',
    async (id, { rejectWithValue, dispatch }) => {
        try {
            await AdminService.deleteUser(id);
            dispatch(fetchUsers())
            return id;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchPrinters = createAsyncThunk(
    'settings/fetchPrinters',
    async (_, { rejectWithValue }) => {
        try {
            const res = await AdminService.listPrinters();
            return res.data.items;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const fetchUsers = createAsyncThunk(
    'settings/fetchUsers',
    async (_, { rejectWithValue }) => {
        try {
            const res = await AdminService.listUsers();
            return res.data.items;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const fetchRoles = createAsyncThunk(
    'settings/fetchRoles',
    async (_, { rejectWithValue }) => {
        try {
            const res = await AdminService.listRoles();
            return res.data.items;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const fetchPermissions = createAsyncThunk(
    'settings/fetchPermissions',
    async (_, { rejectWithValue }) => {
        try {
            const res = await AdminService.listPermissions();
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const createTerminal = createAsyncThunk<
    TerminalOut,
    TerminalIn,
    { rejectValue: Errors }
>(
    'settings/createTerminal',
    async (data, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.createTerminal(data);
            dispatch(fetchTerminals());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const issueTerminalToken = createAsyncThunk<
    TerminalTokenOut,
    number,
    { rejectValue: Errors }
>(
    'settings/issueTerminalToken',
    async (id, { rejectWithValue }) => {
        try {
            const res = await AdminService.issueTerminalToken(id);
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const createPrinter = createAsyncThunk<
    PrinterAdminOut,
    PrinterIn,
    { rejectValue: Errors }
>(
    'settings/createPrinter',
    async (data, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.createPrinter(data);
            dispatch(fetchPrinters());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const createUser = createAsyncThunk<
    UserOut,
    UserCreateIn,
    { rejectValue: Errors }
>(
    'settings/createUser',
    async (data, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.createUser(data);
            dispatch(fetchUsers());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const blockUser = createAsyncThunk<
    UserOut,
    number,
    { rejectValue: Errors }
>(
    'settings/blockUser',
    async (id, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.blockUser(id);
            dispatch(fetchUsers());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const unblockUser = createAsyncThunk<
    UserOut,
    number,
    { rejectValue: Errors }
>(
    'settings/unblockUser',
    async (id, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.unblockUser(id);
            dispatch(fetchUsers());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const createRole = createAsyncThunk<
    RoleOut,
    RoleIn,
    { rejectValue: Errors }
>(
    'settings/createRole',
    async (data, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.createRole(data);
            dispatch(fetchRoles());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const updateRole = createAsyncThunk<
    RoleOut,
    { id: number; data: RoleIn },
    { rejectValue: Errors }
>(
    'settings/updateRole',
    async ({ id, data }, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.updateRole(id, data);
            dispatch(fetchRoles());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const deleteRole = createAsyncThunk<
    void,
    number,
    { rejectValue: Errors }
>(
    'settings/deleteRole',
    async (id, { rejectWithValue, dispatch }) => {
        try {
            await AdminService.deleteRole(id);
            dispatch(fetchRoles());
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const fetchPairings = createAsyncThunk<
    TerminalPairingAdminOut[],
    { conferenceId: number | null; status?: string },
    { rejectValue: Errors }
>(
    'settings/fetchPairings',
    async ({ conferenceId, status }, { rejectWithValue }) => {
        try {
            const res = await AdminService.listTerminalPairings(conferenceId, status);
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const issuePrinterToken = createAsyncThunk<
    PrinterTokenOut,
    number,
    { rejectValue: Errors }
>(
    'settings/issuePrinterToken',
    async (id, { rejectWithValue }) => {
        try {
            const res = await AdminService.issuePrinterToken(id);
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const approvePairing = createAsyncThunk<
    TerminalPairingAdminOut,
    { pairingId: number; conferenceId: number | null; data: TerminalPairingApproveIn },
    { rejectValue: Errors }
>(
    'settings/approvePairing',
    async ({ pairingId, conferenceId, data }, { rejectWithValue, dispatch }) => {
        try {
            const res = await AdminService.approveTerminalPairing(pairingId, data);
            void dispatch(fetchPairings({ conferenceId }));
            void dispatch(fetchTerminals());
            void dispatch(fetchPrinters());
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const rejectPairing = createAsyncThunk<
    void,
    { pairingId: number; conferenceId: number | null },
    { rejectValue: Errors }
>(
    'settings/rejectPairing',
    async ({ pairingId, conferenceId }, { rejectWithValue, dispatch }) => {
        try {
            await AdminService.rejectTerminalPairing(pairingId);
            void dispatch(fetchPairings({ conferenceId }));
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const issueConferenceCode = createAsyncThunk<
    { conferenceId: number; code: string },
    number,
    { rejectValue: Errors }
>(
    'settings/issueConferenceCode',
    async (conferenceId, { rejectWithValue }) => {
        try {
            const res = await ConferenceService.issuePairingCode(conferenceId);
            return { conferenceId, code: res.data.code };
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const issuePrinterCode = createAsyncThunk<
    { printerId: number; code: string; expiresAt: string },
    number,
    { rejectValue: Errors }
>(
    'settings/issuePrinterCode',
    async (printerId, { rejectWithValue }) => {
        try {
            const res = await AdminService.issuePrinterPairingCode(printerId);
            return { printerId, code: res.data.code, expiresAt: res.data.expires_at };
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    });

export const fetchSignupSettings = createAsyncThunk<
    SignupSettings,
    number,
    { rejectValue: Errors }
>(
    'settings/fetchSignupSettings',
    async (conferenceId, { rejectWithValue }) => {
        try {
            const res = await AdminService.getSignupSettings(conferenceId);
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const saveSignupSettings = createAsyncThunk<
    SignupSettings,
    { conferenceId: number; enabled: boolean; consent_text?: string },
    { rejectValue: Errors }
>(
    'settings/saveSignupSettings',
    async ({ conferenceId, enabled, consent_text }, { rejectWithValue }) => {
        try {
            const res = await AdminService.saveSignupSettings(conferenceId, { enabled, consent_text });
            return res.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const settingsSlice = createSlice({
    name: 'settings',
    initialState,
    reducers: {
        clearLastToken(state) {
            state.lastIssuedToken = null;
        },
        clearActionStatus(state) {
            state.actionStatus = 'idle';
            state.error = null;
        },
        clearConferenceCode(state) {
            state.conferenceCode = null;
        },
        clearPrinterCode(state) {
            state.printerCode = null;
        },
        clearPairings(state) {
            state.pairings = [];
            state.pairingsStatus = 'idle';
            state.pairingsError = null;
        }
    },
    extraReducers: (builder) => {
        builder.addCase(deleteTerminal.fulfilled, (state, action) => {
            state.terminals = state.terminals.filter(t => t.id !== action.payload);
        });
        builder.addCase(deletePrinter.fulfilled, (state, action) => {
            state.printers = state.printers.filter(p => p.id !== action.payload);
        });
        builder.addCase(deleteUser.fulfilled, (state, action) => {
            state.users = state.users.filter(u => u.id !== action.payload);
        });
        builder.addCase(fetchTerminals.fulfilled, (state, action) => {
            state.terminals = action.payload;
        });
        builder.addCase(fetchPrinters.fulfilled, (state, action) => {
            state.printers = action.payload;
        });
        builder.addCase(fetchUsers.fulfilled, (state, action) => {
            state.users = action.payload;
        });
        builder.addCase(fetchRoles.fulfilled, (state, action) => {
            state.roles = action.payload;
        });
        builder.addCase(fetchPermissions.fulfilled, (state, action) => {
            state.permissions = action.payload;
        });

        builder.addCase(fetchPairings.pending, (state) => {
            state.pairingsStatus = 'loading';
            state.pairingsError = null;
        });
        builder.addCase(fetchPairings.fulfilled, (state, action) => {
            state.pairingsStatus = 'success';
            state.pairings = action.payload;
        });
        builder.addCase(fetchPairings.rejected, (state, action) => {
            state.pairingsStatus = 'error';
            state.pairingsError = action.payload ?? null;
        });

        builder.addCase(fetchSignupSettings.pending, (state) => {
            state.signupSettingsStatus = 'loading';
            state.signupSettingsError = null;
        });
        builder.addCase(fetchSignupSettings.fulfilled, (state, action) => {
            state.signupSettingsStatus = 'success';
            state.signupSettings = action.payload;
        });
        builder.addCase(fetchSignupSettings.rejected, (state, action) => {
            state.signupSettingsStatus = 'error';
            state.signupSettingsError = action.payload ?? null;
        });

        builder.addCase(saveSignupSettings.pending, (state) => {
            state.signupSettingsStatus = 'loading';
            state.signupSettingsError = null;
        });
        builder.addCase(saveSignupSettings.fulfilled, (state, action) => {
            state.signupSettingsStatus = 'success';
            state.signupSettings = action.payload;
        });
        builder.addCase(saveSignupSettings.rejected, (state, action) => {
            state.signupSettingsStatus = 'error';
            state.signupSettingsError = action.payload ?? null;
        });

        builder.addCase(issueTerminalToken.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.lastIssuedToken = action.payload.token;
        });

        builder.addCase(issuePrinterToken.fulfilled, (state) => {
            state.actionStatus = 'success';
        });

        builder.addCase(issueConferenceCode.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.conferenceCode = {
                conferenceId: action.payload.conferenceId,
                code: action.payload.code
            };
        });

        builder.addCase(issuePrinterCode.fulfilled, (state, action) => {
            state.actionStatus = 'success';
            state.printerCode = action.payload;
        });

        builder.addMatcher(
            isAnyOf(
                createTerminal.pending, createPrinter.pending, createUser.pending,
                createRole.pending, updateRole.pending, deleteRole.pending,
                approvePairing.pending, rejectPairing.pending,
                issueConferenceCode.pending, issuePrinterCode.pending,
                blockUser.pending, unblockUser.pending, issueTerminalToken.pending,
                issuePrinterToken.pending
            ),
            (state) => {
                state.actionStatus = 'loading';
                state.error = null;
            }
        );

        builder.addMatcher(
            isAnyOf(
                createTerminal.rejected, createPrinter.rejected, createUser.rejected,
                createRole.rejected, updateRole.rejected, deleteRole.rejected,
                approvePairing.rejected, rejectPairing.rejected,
                issueConferenceCode.rejected, issuePrinterCode.rejected,
                blockUser.rejected, unblockUser.rejected, issueTerminalToken.rejected,
                issuePrinterToken.rejected
            ),
            (state, action) => {
                state.actionStatus = 'error';
                state.error = action.payload ?? null;
            }
        );

        builder.addMatcher(
            isAnyOf(
                createTerminal.fulfilled, createPrinter.fulfilled, createUser.fulfilled,
                createRole.fulfilled, updateRole.fulfilled, deleteRole.fulfilled,
                approvePairing.fulfilled, rejectPairing.fulfilled,
                blockUser.fulfilled, unblockUser.fulfilled
            ),
            (state) => {
                state.actionStatus = 'success';
            }
        );
    },
});

export const {
    clearLastToken, clearActionStatus, clearConferenceCode, clearPrinterCode, clearPairings,
} = settingsSlice.actions;
export const settingsReducer = settingsSlice.reducer;