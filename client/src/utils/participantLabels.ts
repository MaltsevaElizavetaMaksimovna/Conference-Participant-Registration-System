const PARTICIPANT_FLAG_LABELS: Record<string, string> = {
    error_reported: 'Сообщил об ошибке',
    sticker_not_printed: 'Наклейка не напечатана',
    data_changed: 'Данные изменены',
    manual_added: 'Добавлен вручную',
    foreign_code: 'Чужой код',
};

export function participantFlagLabel(code: string): string {
    return PARTICIPANT_FLAG_LABELS[code] ?? code;
}
