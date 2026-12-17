import { useEffect, useState } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch } from '~/hooks/redux';
import {
    createParticipant,
    checkDuplicates,
    fetchParticipants,
    registerParticipantFromDesk,
    uploadParticipantPhoto,
} from '~/store/reducers/AdminSlice';
import type { ParticipantShort } from '~/models/api';
import type { Errors } from '~/models/Errors';

interface Props {
    onClose: () => void;
}

export const AddParticipantModal = ({ onClose }: Props) => {
    const dispatch = useAppDispatch();
    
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
        with_sticker: true, // <--- Только этот флаг
    });

    const [error, setError] = useState<string | null>(null);
    const [isChecking, setIsChecking] = useState(false);
    const [duplicates, setDuplicates] = useState<ParticipantShort[] | null>(null);
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [photoPreview, setPhotoPreview] = useState('');

    useEffect(() => {
        if (!photoFile) {
            setPhotoPreview('');
            return;
        }
        const url = URL.createObjectURL(photoFile);
        setPhotoPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [photoFile]);

    const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
        const { name, value, type, checked } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

const saveParticipant = async () => {
    let createdId: number | null = null;
    try {
        if (photoFile) {
            // Сначала добавляем участника без регистрации, чтобы фото успело попасть
            // на первый же напечатанный бейдж.
            const created = await dispatch(createParticipant({
                ...formData,
                register: false,
                with_sticker: false,
            })).unwrap();
            createdId = created.participant.id;
            await dispatch(uploadParticipantPhoto({ id: createdId, file: photoFile })).unwrap();
            await dispatch(registerParticipantFromDesk({
                id: createdId,
                data: { with_sticker: formData.with_sticker },
            })).unwrap();
        } else {
            await dispatch(createParticipant({
                ...formData,
                register: true,
                with_sticker: formData.with_sticker,
            })).unwrap();
        }
        
        void dispatch(fetchParticipants());
        onClose();
    } catch (err) {
        const parsed = err as Errors;
        if (createdId !== null) {
            void dispatch(fetchParticipants());
            setError(
                `Участник добавлен в список, но завершить действие не удалось: ${
                    parsed.message || 'неизвестная ошибка'
                }. Закройте окно и завершите действие в карточке участника.`
            );
        } else {
            setError(parsed.message || 'Ошибка при добавлении');
        }
    }
};

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!formData.last_name.trim() || !formData.first_name.trim()) {
            setError('Фамилия и Имя обязательны');
            return;
        }

        setIsChecking(true);
        setError(null);

        try {
            const result = await dispatch(checkDuplicates({
                last_name: formData.last_name.trim(),
                first_name: formData.first_name.trim(),
            })).unwrap();

            if (result.items && result.items.length > 0) {
                setDuplicates(result.items);
            } else {
                await saveParticipant();
            }
        } catch (err) {
            const parsed = err as Errors;
            setError(parsed.message || 'Ошибка при проверке дублей');
        } finally {
            setIsChecking(false);
        }
    };

    // --- ЭКРАН ДУБЛЕЙ ---
    if (duplicates) {
        return (
            <div className="add_user_modal_container" onClick={onClose}>
                <div className="add_user_modal add_user_modal_lg" onClick={e => e.stopPropagation()}>
                    <div className="add_user_modal_header">
                        <h2 className="add_user_modal_title">Возможно, участник уже есть в списке</h2>
                        <button className="icon_btn" onClick={onClose}>✖</button>
                    </div>

                    <div className="modal_content">
                        <p className="modal_hint">
                            Мы нашли похожих участников. Пожалуйста, проверьте, нет ли его среди них.
                        </p>

                        <div className="table_wrapper modal_table_scroll">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>ФИО</th>
                                        <th>Организация</th>
                                        <th>Статус</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {duplicates.map(d => (
                                        <tr key={d.id}>
                                            <td>{d.full_name}</td>
                                            <td>{d.organization || '—'}</td>
                                            <td>
                                                <span className={`badge ${
                                                    d.status === 'registered' ? 'badge_success' :
                                                    d.status === 'registered_no_sticker' ? 'badge_warn' : 'badge_muted'
                                                }`}>
                                                    {d.status === 'registered' ? 'Зарегистрирован' :
                                                     d.status === 'registered_no_sticker' ? 'Без наклейки' : 'Не пришел'}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="modal_actions">
                            <button className="btn btn_secondary" onClick={() => setDuplicates(null)}>
                                Вернуться к редактированию
                            </button>
                            <button className="btn btn_danger" onClick={saveParticipant}>
                                Всё равно добавить
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">Добавить участника</h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <input 
                        name="last_name"
                        className="modal_input" 
                        placeholder="Фамилия *" 
                        value={formData.last_name} 
                        onChange={handleChange} 
                        required 
                    />
                    <input 
                        name="first_name"
                        className="modal_input" 
                        placeholder="Имя *" 
                        value={formData.first_name} 
                        onChange={handleChange} 
                        required 
                    />
                    <input 
                        name="middle_name"
                        className="modal_input" 
                        placeholder="Отчество" 
                        value={formData.middle_name} 
                        onChange={handleChange} 
                    />
                    <input 
                        name="position"
                        className="modal_input" 
                        placeholder="Должность" 
                        value={formData.position} 
                        onChange={handleChange} 
                    />
                    <input 
                        name="organization"
                        className="modal_input" 
                        placeholder="Организация" 
                        value={formData.organization} 
                        onChange={handleChange} 
                    />
                    <input
                        name="last_name_en"
                        className="modal_input"
                        placeholder="Фамилия (EN)"
                        value={formData.last_name_en}
                        onChange={handleChange}
                    />
                    <input
                        name="first_name_en"
                        className="modal_input"
                        placeholder="Имя (EN)"
                        value={formData.first_name_en}
                        onChange={handleChange}
                    />
                    <input
                        name="middle_name_en"
                        className="modal_input"
                        placeholder="Отчество (EN)"
                        value={formData.middle_name_en}
                        onChange={handleChange}
                    />
                    <input
                        name="position_en"
                        className="modal_input"
                        placeholder="Должность (EN)"
                        value={formData.position_en}
                        onChange={handleChange}
                    />
                    <input
                        name="organization_en"
                        className="modal_input"
                        placeholder="Организация (EN)"
                        value={formData.organization_en}
                        onChange={handleChange}
                    />

                    <div className="participant_photo_upload">
                        <label className="participant_photo_upload_label">
                            <span>Фото участника <small>(необязательно)</small></span>
                            <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                onChange={e => setPhotoFile(e.target.files?.[0] ?? null)}
                            />
                        </label>
                        {photoPreview && (
                            <div className="participant_photo_upload_preview">
                                <img src={photoPreview} alt="Выбранное фото участника" />
                                <button
                                    type="button"
                                    className="icon_btn"
                                    onClick={() => setPhotoFile(null)}
                                >
                                    Убрать фото
                                </button>
                            </div>
                        )}
                    </div>

                    <label className="modal_checkbox">
                        <input 
                            type="checkbox" 
                            name="with_sticker"
                            checked={formData.with_sticker}
                            onChange={handleChange} 
                        />
                        Напечатать наклейку
                    </label>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary modal_submit" disabled={isChecking}>
                        {isChecking ? 'Проверка дублей...' : 'Добавить'}
                    </button>
                </form>
            </div>
        </div>
    );
};
