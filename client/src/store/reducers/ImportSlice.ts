import {createAsyncThunk, createSlice} from '@reduxjs/toolkit';
import {ImportService} from '~/services/ImportService';
import {parseError} from '~/utils/ParseError';
import type {Errors} from '~/models/Errors';
import type {ImportAcceptedOut, ImportReportOut} from '~/models/api';

interface ImportState {
    uploadStatus: 'idle' | 'loading' | 'success' | 'error';
    uploadError: Errors | null;
    reportStatus: 'idle' | 'loading' | 'success' | 'error';
    report: ImportReportOut | null;
    isDownloading: boolean;
    downloadError: Errors | null;
}

const initialState: ImportState = {
    uploadStatus: 'idle',
    uploadError: null,
    reportStatus: 'idle',
    report: null,
    isDownloading: false,
    downloadError: null,
};

let mockReportCallCount = 0;


export const uploadImportFile = createAsyncThunk<
    ImportAcceptedOut,
    { conferenceId: number; file: File },
    { rejectValue: Errors }
>('import/upload',
    async ({conferenceId, file}, {rejectWithValue}) => {
        try {
            const response = await ImportService.uploadFile(conferenceId, file);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const downloadImportTemplate = createAsyncThunk<
    Blob,
    void,
    { rejectValue: Errors }
>(
    'import/downloadTemplate',
    async (_, {rejectWithValue}) => {
        try {
            const response = await ImportService.downloadTemplate();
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
    async ({conferenceId, batchId}, {rejectWithValue}) => {
        try {
            const response = await ImportService.getReport(conferenceId, batchId);
            return response.data;
        } catch (e) {
            return rejectWithValue(parseError(e));
        }
    }
);

export const importSlice = createSlice({
    name: 'import',
    initialState,
    reducers: {
        resetImport(state) {
            state.uploadStatus = 'idle';
            state.uploadError = null;
            state.reportStatus = 'idle';
            state.report = null;
        },
    },
    extraReducers: (builder) => {
        builder.addCase(uploadImportFile.pending, (state) => {
            state.uploadStatus = 'loading';
            state.uploadError = null;
            state.report = null;
        });
        builder.addCase(uploadImportFile.fulfilled, (state) => {
            state.uploadStatus = 'success';
        });
        builder.addCase(uploadImportFile.rejected, (state, action) => {
            state.uploadStatus = 'error';
            state.uploadError = action.payload ?? null;
        });

        builder.addCase(fetchImportReport.pending, (state) => {
            state.reportStatus = 'loading';
        });
        builder.addCase(fetchImportReport.fulfilled, (state, action) => {
            state.reportStatus = 'success';
            state.report = action.payload;
        });
        builder.addCase(fetchImportReport.rejected, (state) => {
            state.reportStatus = 'error';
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

export const {resetImport} = importSlice.actions;
export const importReducer = importSlice.reducer;
