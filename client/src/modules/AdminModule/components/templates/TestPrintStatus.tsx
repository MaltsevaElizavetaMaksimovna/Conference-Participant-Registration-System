import { useEffect, useState } from "react";
import type { PrintJobOut } from "~/models/api";
import { DeskService } from "~/services/DeskService";
import { parseError } from "~/utils/ParseError";

const printStatuses: Record<PrintJobOut['status'], string> = {
    pending: 'В очереди', 
    sent: 'Передано агенту', 
    done: 'Передано принтеру', 
    error: 'Ошибка печати',
};


export function TestPrintStatus({ jobId }: { jobId: number }) {
    const [job, setJob] = useState<PrintJobOut | null>(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        let timer: number | undefined;

        async function poll() {
            try {
                const { data } = await DeskService.getPrintJob(jobId, controller.signal);
                if (controller.signal.aborted) return;
                setJob(data);
                if (data.status === 'pending' || data.status === 'sent') {
                    timer = window.setTimeout(poll, 1000);
                }
            } catch (err) {
                if (!controller.signal.aborted) setError(parseError(err).message);
            }
        }

        void poll();
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [attempt, jobId]);

    return (
        <div className="template_actions">
            <p role="status">
                Задание №{jobId}. {job ? printStatuses[job.status] : 'Получаем статус…'}
                {job?.error ? ` — ${job.error}` : ''}
            </p>
            {error && (
                <>
                    <span role="alert">{error}</span>
                    <button 
                        className="icon_btn" 
                        type="button" 
                        onClick={() => {
                            setError('');
                            setAttempt(value => value + 1);
                        }}
                    >
                        Обновить статус
                    </button>
                </>
            )}
        </div>
    );
}