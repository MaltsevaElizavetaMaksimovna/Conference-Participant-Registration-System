import { useState, useEffect } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { createRole, updateRole, fetchPermissions } from '~/store/reducers/SettingsSlice';
import type { RoleOut } from '~/models/api';
import type { Errors } from '~/models/Errors';

interface RoleModalProps {
    role?: RoleOut | null;
    onClose: () => void;
}

export const RoleModal = ({ role, onClose }: RoleModalProps) => {
    const dispatch = useAppDispatch();
    const permissions = useAppSelector(state => state.settingsReducer.permissions);

    const [name, setName] = useState(role?.name || '');
    const [selectedPerms, setSelectedPerms] = useState<string[]>(role?.permissions || []);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        dispatch(fetchPermissions());
    }, [dispatch]);

    const handleTogglePerm = (code: string) => {
        setSelectedPerms(prev =>
            prev.includes(code) ? prev.filter(p => p !== code) : [...prev, code]
        );
    };

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (saving) return;

        if (!name.trim()) {
            setError('Название роли обязательно');
            return;
        }
        if (selectedPerms.length === 0) {
            setError('Выберите хотя бы одно разрешение');
            return;
        }

        setSaving(true);
        setError(null);

        try {
            if (role) {
                await dispatch(updateRole({ id: role.id, data: { name, permissions: selectedPerms as any } })).unwrap();
            } else {
                await dispatch(createRole({ name, permissions: selectedPerms as any })).unwrap();
            }
            onClose();
        } catch (err) {
            const parsed = err as Errors;
            setError(parsed.message || 'Ошибка при сохранении роли');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal add_user_modal_lg" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">
                        {role ? 'Редактировать роль' : 'Создать роль'}
                    </h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <input
                        className="modal_input"
                        placeholder="Название роли *"
                        value={name}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
                        required
                    />

                    <div className="role_permissions_block">
                        <label className="role_permissions_label">Разрешения:</label>
                        <div className="role_permissions_list">
                            {permissions.map(p => (
                                <label key={p.code} className="modal_checkbox">
                                    <input
                                        type="checkbox"
                                        checked={selectedPerms.includes(p.code)}
                                        onChange={() => handleTogglePerm(p.code)}
                                    />
                                    <span>{p.title}</span>
                                </label>
                            ))}
                            {permissions.length === 0 && (
                                <span className="modal_hint">Загрузка разрешений...</span>
                            )}
                        </div>
                    </div>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary modal_submit" disabled={saving}>
                        {role ? 'Сохранить изменения' : 'Создать роль'}
                    </button>
                </form>
            </div>
        </div>
    );
};