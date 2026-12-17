import { useEffect, useState } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import {
    fetchParticipantById,
    clearSelected,
    reprintSticker,
    foreignCode,
    updateParticipant,
    registerParticipantFromDesk,
    uploadParticipantPhoto,
} from '~/store/reducers/AdminSlice';
import type { ChangeEvent } from 'react';
import { participantFlagLabel } from '~/utils/participantLabels';

export const ParticipantCardModal = () => {
    const dispatch = useAppDispatch();
    const { 
        selected: participant, 
        selectedId, 
        selectedError, 
        selectedStatus,
        actionError, 
        actionStatus 
    } = useAppSelector(state => state.adminReducer);

    const [isEditing, setIsEditing] = useState(false);
    const [reprinting, setReprinting] = useState(false);
    const [photoUploading, setPhotoUploading] = useState(false);
    const [photoError, setPhotoError] = useState('');
    
    const [formData, setFormData] = useState({
        last_name: '',
        first_name: '',
        middle_name: '',
        position: '',
        organization: '',
        last_name_en: '',
        first_name_en: '',
        middle_name_en: '',
        position_en: '',
        organization_en: '',
    });

    useEffect(() => {
        if (selectedId !== null) {
            dispatch(fetchParticipantById(selectedId));
        }
    }, [dispatch, selectedId]);

    useEffect(() => {
        if (participant && !isEditing) {
            setFormData({
                last_name: participant.last_name || '',
                first_name: participant.first_name || '',
                middle_name: participant.middle_name || '',
                position: participant.position || '',
                organization: participant.organization || '',
                last_name_en: participant.last_name_en || '',
                first_name_en: participant.first_name_en || '',
                middle_name_en: participant.middle_name_en || '',
                position_en: participant.position_en || '',
                organization_en: participant.organization_en || '',
            });
        }
    }, [participant, isEditing]);

    const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSaveEdit = async () => {
        const result = await dispatch(updateParticipant({ id: participant!.id, data: formData }));
        if (updateParticipant.fulfilled.match(result)) {
            setIsEditing(false);
        }
    };

    const handleRegister = (withSticker: boolean) => {
        if (participant) {
            dispatch(registerParticipantFromDesk({ id: participant.id, data: { with_sticker: withSticker } }));
        }
    };

    const handleReprint = async () => {
        if (!participant) return;
        setReprinting(true);
        try {
            await dispatch(reprintSticker(participant.id));
        } finally {
            setReprinting(false);
        }
    };

    const handleForeignCode = () => {
        if (!participant) return;
        if (window.confirm('Вы уверены, что хотите зарегистрировать по чужому коду? Старая наклейка будет аннулирована.')) {
            dispatch(foreignCode(participant.id));
        }
    };

    const handlePhotoUpload = async (file: File | null) => {
        if (!file || !participant) return;
        setPhotoUploading(true);
        setPhotoError('');
        try {
            await dispatch(uploadParticipantPhoto({ id: participant.id, file })).unwrap();
        } catch (err) {
            setPhotoError((err as { message?: string })?.message || 'Не удалось загрузить фото');
        } finally {
            setPhotoUploading(false);
        }
    };

    if (!participant) {
        return (
            <div className="add_user_modal_container" onClick={() => dispatch(clearSelected())}>
                <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                    <div className="modal_content center">
                        {selectedStatus !== 'error' && <div className="terminal_spinner" />}
                        <p>
                            {selectedStatus === 'error' 
                                ? selectedError?.message ?? 'Не удалось загрузить карточку' 
                                : 'Загрузка карточки участника...'}
                        </p>
                        <button className="icon_btn" onClick={() => dispatch(clearSelected())}>Закрыть</button>
                    </div>
                </div>
            </div>
        );
    }

    const { actions, status, registration, history, print_count, rescan_count, flags } = participant;

    return (
        <div className="add_user_modal_container" onClick={() => dispatch(clearSelected())}>
            <div className="add_user_modal add_user_modal_lg" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">Карточка участника</h2>
                    <button className="icon_btn" onClick={() => dispatch(clearSelected())}>✖</button>
                </div>

                <div className="modal_content">
                    {actionError && <p role="alert" className="modal_error">{actionError.message}</p>}
                    
                    <div className="participant_card_header">
                        <div className="participant_photo_column">
                            {participant.photo_url ? (
                                <img
                                    key={participant.photo_url}
                                    src={participant.photo_url}
                                    alt="Фото"
                                    className="participant_card_photo"
                                />
                            ) : (
                                <div className="participant_card_photo placeholder">
                                    Нет фото
                                </div>
                            )}
                            {actions.can_edit && (
                                <label className={`btn btn_secondary participant_photo_btn${photoUploading ? ' participant_photo_btn_busy' : ''}`}>
                                    {photoUploading
                                        ? 'Загружаем…'
                                        : participant.photo_url ? 'Заменить фото' : 'Загрузить фото'}
                                    <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        hidden
                                        disabled={photoUploading}
                                        onChange={e => {
                                            const file = e.target.files?.[0] ?? null;
                                            e.target.value = '';
                                            void handlePhotoUpload(file);
                                        }}
                                    />
                                </label>
                            )}
                            {photoError && <p role="alert" className="participant_photo_error">{photoError}</p>}
                        </div>

                        <div className="participant_card_info">
                            {isEditing ? (
                                <div className="modal_stack">
                                    <input name="last_name" className="modal_input" value={formData.last_name} onChange={handleChange} placeholder="Фамилия" />
                                    <input name="first_name" className="modal_input" value={formData.first_name} onChange={handleChange} placeholder="Имя" />
                                    <input name="middle_name" className="modal_input" value={formData.middle_name} onChange={handleChange} placeholder="Отчество" />
                                    <input name="position" className="modal_input" value={formData.position} onChange={handleChange} placeholder="Должность" />
                                    <input name="organization" className="modal_input" value={formData.organization} onChange={handleChange} placeholder="Организация" />
                                    <input name="last_name_en" className="modal_input" value={formData.last_name_en} onChange={handleChange} placeholder="Фамилия (EN)" />
                                    <input name="first_name_en" className="modal_input" value={formData.first_name_en} onChange={handleChange} placeholder="Имя (EN)" />
                                    <input name="middle_name_en" className="modal_input" value={formData.middle_name_en} onChange={handleChange} placeholder="Отчество (EN)" />
                                    <input name="position_en" className="modal_input" value={formData.position_en} onChange={handleChange} placeholder="Должность (EN)" />
                                    <input name="organization_en" className="modal_input" value={formData.organization_en} onChange={handleChange} placeholder="Организация (EN)" />
                                </div>
                            ) : (
                                <>
                                    <h3 className="participant_card_name">
                                        {[participant.last_name, participant.first_name, participant.middle_name].filter(Boolean).join(' ')}
                                    </h3>
                                    <p className="participant_card_sub">{participant.position || 'Должность не указана'}</p>
                                    <p className="participant_card_sub">{participant.organization || 'Организация не указана'}</p>
                                    {(participant.last_name_en || participant.first_name_en || participant.middle_name_en) && (
                                        <p className="participant_card_sub">
                                            {[participant.last_name_en, participant.first_name_en, participant.middle_name_en].filter(Boolean).join(' ')}
                                        </p>
                                    )}
                                    {participant.position_en && <p className="participant_card_sub">{participant.position_en}</p>}
                                    {participant.organization_en && <p className="participant_card_sub">{participant.organization_en}</p>}
                                    <span className={`badge ${
                                        status === 'registered' ? 'badge_success' :
                                            status === 'registered_no_sticker' ? 'badge_warn' : 'badge_muted'
                                    }`}>
                                        {status === 'registered' ? 'Зарегистрирован' :
                                            status === 'registered_no_sticker' ? 'Зарегистрирован (без наклейки)' : 'Не зарегистрирован'}
                                    </span>
                                </>
                            )}
                        </div>
                    </div>

                    {registration && (
                        <div className="participant_registration_box">
                            <strong>Регистрация:</strong> {new Date(registration.at).toLocaleString('ru-RU')} <br/>
                            <strong>Место:</strong> {registration.source === 'terminal' 
                                ? registration.terminal_name 
                                : `Стойка (${registration.user_login})`}
                        </div>
                    )}

                    <div className="participant_extra_info">
                        {participant.profile_url && (
                            <button
                                type="button"
                                className="btn btn_secondary participant_profile_btn"
                                onClick={() => window.open(participant.profile_url!, '_blank', 'noopener,noreferrer')}
                            >
                                Профиль участника
                            </button>
                        )}
                        <p>Печатей: {print_count}. Повторных сканирований: {rescan_count}.</p>
                    </div>

                    {flags.length > 0 && (
                        <div className="participant_flags">
                            <strong>Пометки:</strong>
                            <div className="participant_flags_list">
                                {flags.map(f => (
                                    <span key={f.code} className="badge badge_warn">
                                        {participantFlagLabel(f.code)}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="participant_actions">
                        {isEditing ? (
                            <>
                                <button className="btn btn_primary" onClick={handleSaveEdit}>Сохранить</button>
                                <button className="btn btn_secondary" onClick={() => setIsEditing(false)}>Отмена</button>
                            </>
                        ) : (
                            <>
                                {actions.can_edit && (
                                    <button className="btn btn_secondary" onClick={() => setIsEditing(true)}>
                                        Редактировать
                                    </button>
                                )}
                                {actions.can_register && (
                                    <>
                                        <button className="btn btn_primary" disabled={actionStatus === 'loading'} onClick={() => handleRegister(true)}>
                                            Зарегистрировать (с наклейкой)
                                        </button>
                                        <button className="btn btn_secondary" disabled={actionStatus === 'loading'} onClick={() => handleRegister(false)}>
                                            Зарегистрировать (без наклейки)
                                        </button>
                                    </>
                                )}
                                {actions.can_reprint && (
                                    <button className="btn btn_secondary" disabled={reprinting || actionStatus === 'loading'} onClick={handleReprint}>
                                        Напечатать повторно
                                    </button>
                                )}
                                {actions.can_foreign_code && (
                                    <button className="btn btn_danger" onClick={handleForeignCode}>
                                        Чужой код
                                    </button>
                                )}
                            </>
                        )}
                    </div>

                    <div className="participant_history">
                        <strong className="participant_history_title">История изменений</strong>
                        {history.length === 0 ? (
                            <p className="participant_card_sub">Изменений нет</p>
                        ) : (
                            <div className="modal_stack">
                                {history.map((h, i) => (
                                    <div key={i} className="participant_history_item">
                                        <span className="participant_card_sub">
                                            {new Date(h.at).toLocaleString('ru-RU')}
                                        </span> — 
                                        <strong> {h.field}</strong>: {h.old || '—'} → {h.new}
                                        {h.user_login && (
                                            <span className="participant_card_sub"> ({h.user_login})</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
