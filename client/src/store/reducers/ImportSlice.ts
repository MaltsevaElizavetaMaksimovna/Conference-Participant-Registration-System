import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { ImportService } from '~/services/ImportService';
import { parseError } from '~/utils/ParseError';
import type { Errors } from '~/models/Errors';
import type { ImportAcceptedOut, ImportBatchShort, ImportReportOut } from '~/models/api';

interface ImportState {
    uploadStatus: 'idle' | 'loading' | 'success' | 'error';
    uploadError: Errors | null;
    reportStatus: 'idle' | 'loading' | 'success' | 'error';
    report: ImportReportOut | null;
    reportError: Errors | null;
    isDownloading: boolean;
    downloadError: Errors | null;
    batch: { conferenceId: number; batchId: number } | null;

    history: ImportBatchShort[];
    historyTotal: number;
    historyStatus: 'idle' | 'loading' | 'success' | 'error';
    historyError: Errors | null;
}

const initialState: ImportState = {
    uploadStatus: 'idle',
    uploadError: null,
    reportStatus: 'idle',
    report: null,
    reportError: null,
    isDownloading: false,
    downloadError: null,
    batch: null,

    history: [],
    historyTotal: 0,
    historyStatus: 'idle',
    historyError: null,
};


export const uploadImportFile = createAsyncThunk<
    ImportAcceptedOut,
    { conferenceId: number; file: File },
    { rejectValue: Errors }
>('import/upload',
    async ({ conferenceId, file }, { rejectWithValue, dispatch }) => {
        try {
            const response = await ImportService.uploadFile(conferenceId, file);
            dispatch(fetchImportHistory({ conferenceId }));
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchImportReport = createAsyncThunk<
    ImportReportOut,
    { conferenceId: number; batchId: number },
    { rejectValue: Errors }
>('import/fetchReport',
    async ({ conferenceId, batchId }, { rejectWithValue }) => {
        try {
            const response = await ImportService.getReport(conferenceId, batchId);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const downloadImportTemplate = createAsyncThunk<
    Blob,
    number,
    { rejectValue: Errors }
>(
    'import/downloadTemplate',
    async (conferenceId, { rejectWithValue }) => {
        try {
            const response = await ImportService.downloadTemplate(conferenceId);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const fetchImportHistory = createAsyncThunk<
    { items: ImportBatchShort[]; total: number },
    { conferenceId: number; limit?: number; offset?: number },
    { rejectValue: Errors }
>('import/fetchHistory',
    async ({ conferenceId, limit = 20, offset = 0 }, { rejectWithValue }) => {
        try {
            const response = await ImportService.listBatches(conferenceId, limit, offset);
            return { items: response.data.items, total: response.data.total };
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const importSlice = createSlice({
    name: 'import',
    initialState,
    reducers: {
        resetImport: () => initialState,
        openBatch(state, action: PayloadAction<{ conferenceId: number; batchId: number }>) {
            state.batch = action.payload;
            state.report = null;
            state.reportError = null;
            state.reportStatus = 'loading';
        },
    },
    extraReducers: (builder) => {
        builder.addCase(uploadImportFile.pending, (state) => {
            state.uploadStatus = 'loading';
            state.uploadError = null;
            state.report = null;
            state.batch = null;
            state.reportError = null;
            state.reportStatus = 'idle';
        });
        builder.addCase(uploadImportFile.fulfilled, (state, action) => {
            state.uploadStatus = 'success';
            state.batch = { conferenceId: action.meta.arg.conferenceId, batchId: action.payload.batch_id };
        });
        builder.addCase(uploadImportFile.rejected, (state, action) => {
            state.uploadStatus = 'error';
            state.uploadError = action.payload ?? null;
        });

        builder.addCase(fetchImportReport.pending, (state) => {
            state.reportStatus = 'loading';
        });
        builder.addCase(fetchImportReport.fulfilled, (state, action) => {
            if (state.batch?.batchId !== action.meta.arg.batchId) return;
            state.reportStatus = 'success';
            state.report = action.payload;
        });
        builder.addCase(fetchImportReport.rejected, (state, action) => {
            if (state.batch?.batchId !== action.meta.arg.batchId || action.meta.aborted) return;
            state.reportError = action.payload ?? null;
            state.reportStatus = 'error';
        });

        builder.addCase(fetchImportHistory.pending, (state) => {
            state.historyStatus = 'loading';
            state.historyError = null;
        });
        builder.addCase(fetchImportHistory.fulfilled, (state, action) => {
            state.historyStatus = 'success';
            state.history = action.payload.items;
            state.historyTotal = action.payload.total;
        });
        builder.addCase(fetchImportHistory.rejected, (state, action) => {
            if (action.meta.aborted) return;
            state.historyStatus = 'error';
            state.historyError = action.payload ?? null;
        });

        builder.addCase(downloadImportTemplate.pending, (state) => {
            state.isDownloading = true;
            state.downloadError = null;
        });
        builder.addCase(downloadImportTemplate.fulfilled, (state) => {
            state.isDownloading = false;
        });
        builder.addCase(downloadImportTemplate.rejected, (state, action) => {
            state.isDownloading = false;
            state.downloadError = action.payload ?? null;
        });
    },
});

export const { resetImport, openBatch } = importSlice.actions;
export const importReducer = importSlice.reducer;
